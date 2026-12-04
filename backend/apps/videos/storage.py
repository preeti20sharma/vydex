"""Object storage for sources and outputs (S3, R2 or MinIO through boto3).

Two buckets:
  ``S3_BUCKET_SOURCE``  originals, uploaded straight from the browser with presigned multipart URLs
  ``S3_BUCKET_MEDIA``   packaged output, posters and sprites, served through the CDN in phase 5

Key layout (by primary key and version, so Swap IDs never moves objects):
  source  orgs/{org}/videos/{pk}/v{version}/source{.ext}
  media   orgs/{org}/videos/{pk}/v{version}/{hls|dash|posters|sprites}/...
  work    work/{pk}/v{version}/...   intermediate MP4s, deleted when packaging finishes
"""

from __future__ import annotations

import contextlib
import math
import mimetypes
import os
from collections.abc import Iterable, Iterator
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING, Any

from django.conf import settings

if TYPE_CHECKING:
    from .models import Video

MIN_PART_SIZE = 8 * 1024 * 1024
MAX_PARTS = 10_000
PRESIGN_UPLOAD_SECONDS = 6 * 60 * 60
PRESIGN_READ_SECONDS = 60 * 60


@lru_cache(maxsize=4)
def _client(endpoint: str | None, region: str, key: str | None, secret: str | None) -> Any:
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=endpoint or None,
        region_name=region,
        aws_access_key_id=key,
        aws_secret_access_key=secret,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def client() -> Any:
    return _client(
        settings.AWS_S3_ENDPOINT_URL,
        settings.AWS_S3_REGION_NAME,
        settings.AWS_ACCESS_KEY_ID,
        settings.AWS_SECRET_ACCESS_KEY,
    )


def signer() -> Any:
    """Client for URLs a browser will use. Inside Docker the workers reach MinIO at
    ``http://minio:9000`` but browsers need ``http://localhost:9000``; SigV4 signs the host, so
    browser URLs are signed for ``AWS_S3_PUBLIC_ENDPOINT_URL`` when it is set."""
    public = getattr(settings, "AWS_S3_PUBLIC_ENDPOINT_URL", None)
    if not public:
        return client()
    return _client(
        public,
        settings.AWS_S3_REGION_NAME,
        settings.AWS_ACCESS_KEY_ID,
        settings.AWS_SECRET_ACCESS_KEY,
    )


def reset_client() -> None:
    """Tests switch endpoints and credentials; drop the cached client."""
    _client.cache_clear()


def source_bucket() -> str:
    return str(settings.S3_BUCKET_SOURCE)


def media_bucket() -> str:
    return str(settings.S3_BUCKET_MEDIA)


# ----------------------------------------------------------------------------- keys


def video_prefix(video: Video, version: int | None = None) -> str:
    v = video.version if version is None else version
    return f"orgs/{video.organization_id}/videos/{video.pk}/v{v}/"


def source_key(video: Video, filename: str) -> str:
    ext = Path(filename).suffix.lower()[:10]
    return f"{video_prefix(video)}source{ext}"


def work_prefix(video: Video, version: int) -> str:
    return f"work/{video.pk}/v{version}/"


def all_video_prefixes(video: Video) -> list[str]:
    """Every prefix any version of the video may have written to."""
    return [f"orgs/{video.organization_id}/videos/{video.pk}/", f"work/{video.pk}/"]


# ----------------------------------------------------------------------------- multipart upload


def part_size_for(size: int) -> int:
    """Smallest whole-MiB part size that keeps the upload under S3's 10,000-part limit."""
    needed = math.ceil(size / (MAX_PARTS - 100)) if size else MIN_PART_SIZE
    mib = 1024 * 1024
    return max(MIN_PART_SIZE, math.ceil(needed / mib) * mib)


def create_multipart(key: str, content_type: str) -> str:
    response = client().create_multipart_upload(
        Bucket=source_bucket(), Key=key, ContentType=content_type or "application/octet-stream"
    )
    return str(response["UploadId"])


def presign_part(key: str, upload_id: str, part_number: int) -> str:
    return str(
        signer().generate_presigned_url(
            "upload_part",
            Params={
                "Bucket": source_bucket(),
                "Key": key,
                "UploadId": upload_id,
                "PartNumber": part_number,
            },
            ExpiresIn=PRESIGN_UPLOAD_SECONDS,
        )
    )


def list_parts(key: str, upload_id: str) -> list[dict[str, Any]]:
    parts: list[dict[str, Any]] = []
    marker = 0
    while True:
        response = client().list_parts(
            Bucket=source_bucket(), Key=key, UploadId=upload_id, PartNumberMarker=marker
        )
        parts += [
            {"PartNumber": p["PartNumber"], "Size": p["Size"], "ETag": p["ETag"]}
            for p in response.get("Parts", [])
        ]
        if not response.get("IsTruncated"):
            return parts
        marker = int(response["NextPartNumberMarker"])


def complete_multipart(key: str, upload_id: str, parts: list[dict[str, Any]]) -> None:
    ordered = [
        {"PartNumber": number, "ETag": etag}
        for number, etag in sorted((int(p["PartNumber"]), str(p["ETag"])) for p in parts)
    ]
    client().complete_multipart_upload(
        Bucket=source_bucket(), Key=key, UploadId=upload_id, MultipartUpload={"Parts": ordered}
    )


def abort_multipart(key: str, upload_id: str) -> None:
    from botocore.exceptions import ClientError

    with contextlib.suppress(ClientError):  # already completed or aborted
        client().abort_multipart_upload(Bucket=source_bucket(), Key=key, UploadId=upload_id)


# ----------------------------------------------------------------------------- objects


def head(bucket: str, key: str) -> dict[str, Any] | None:
    from botocore.exceptions import ClientError

    try:
        return dict(client().head_object(Bucket=bucket, Key=key))
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
            return None
        raise


def presigned_get(
    bucket: str,
    key: str,
    seconds: int = PRESIGN_READ_SECONDS,
    *,
    public: bool = False,
    filename: str | None = None,
) -> str:
    """``public=True`` for URLs handed to a browser; workers use the internal endpoint.
    ``filename`` makes the browser save the object under that name."""
    signing = signer() if public else client()
    params = {"Bucket": bucket, "Key": key}
    if filename:
        safe = "".join(c for c in filename if c.isprintable() and c not in '"\\') or "download"
        params["ResponseContentDisposition"] = f'attachment; filename="{safe}"'
    return str(signing.generate_presigned_url("get_object", Params=params, ExpiresIn=seconds))


def download(bucket: str, key: str, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    client().download_file(bucket, key, str(path))


def upload_file(path: Path, bucket: str, key: str, content_type: str | None = None) -> int:
    ctype = content_type or content_type_for(path.name)
    client().upload_file(str(path), bucket, key, ExtraArgs={"ContentType": ctype})
    return path.stat().st_size


def upload_bytes(data: bytes, bucket: str, key: str, content_type: str) -> int:
    client().put_object(Bucket=bucket, Key=key, Body=data, ContentType=content_type)
    return len(data)


def upload_tree(root: Path, bucket: str, prefix: str) -> dict[str, int]:
    """Upload every file below ``root`` to ``prefix``; returns ``{relative path: bytes}``."""
    sizes: dict[str, int] = {}
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        rel = path.relative_to(root).as_posix()
        sizes[rel] = upload_file(path, bucket, prefix + rel)
    return sizes


def iter_objects(bucket: str, prefix: str) -> Iterator[dict[str, Any]]:
    paginator = client().get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        yield from page.get("Contents", [])


def prefix_size(bucket: str, prefix: str) -> int:
    return sum(int(o["Size"]) for o in iter_objects(bucket, prefix))


def delete_keys(bucket: str, keys: Iterable[str]) -> int:
    batch: list[dict[str, str]] = []
    deleted = 0
    for key in keys:
        batch.append({"Key": key})
        if len(batch) == 1000:
            client().delete_objects(Bucket=bucket, Delete={"Objects": batch, "Quiet": True})
            deleted += len(batch)
            batch = []
    if batch:
        client().delete_objects(Bucket=bucket, Delete={"Objects": batch, "Quiet": True})
        deleted += len(batch)
    return deleted


def delete_prefix(bucket: str, prefix: str) -> int:
    if not prefix or not prefix.endswith("/"):
        raise ValueError(f"Refusing to delete an unbounded prefix: {prefix!r}")
    return delete_keys(bucket, (o["Key"] for o in iter_objects(bucket, prefix)))


CONTENT_TYPES = {
    ".m3u8": "application/vnd.apple.mpegurl",
    ".mpd": "application/dash+xml",
    ".m4s": "video/iso.segment",
    ".ts": "video/mp2t",
    ".vtt": "text/vtt",
    ".mp4": "video/mp4",
    ".jpg": "image/jpeg",
}


def content_type_for(name: str) -> str:
    ext = os.path.splitext(name)[1].lower()
    return CONTENT_TYPES.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"


MAX_READ_BYTES = 8 * 1024 * 1024


def read_bytes(bucket: str, key: str, max_bytes: int = MAX_READ_BYTES) -> bytes | None:
    """A small object's bytes (manifests, caption files), or None when it does not exist."""
    from botocore.exceptions import ClientError

    try:
        response = client().get_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
            return None
        raise
    body = response["Body"]
    try:
        data = body.read(max_bytes + 1)
    finally:
        body.close()
    if len(data) > max_bytes:
        raise ValueError(f"{key} is larger than {max_bytes} bytes")
    return bytes(data)

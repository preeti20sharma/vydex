# ruff: noqa: S101  (a check script: each assert is a check)
"""Create the native stack's buckets and their CORS rules (what ``minio-init`` does in Docker).

    backend/.venv/Scripts/python.exe scripts/native/s3_init.py [--check]

Reads the endpoint and keys from the environment (``AWS_S3_ENDPOINT_URL``, ``AWS_ACCESS_KEY_ID``,
``AWS_SECRET_ACCESS_KEY``, ``S3_BUCKET_SOURCE``, ``S3_BUCKET_MEDIA``), with the native defaults.
The CORS rules come from ``infra/minio/cors.json`` (source bucket: browser uploads) and
``cors-media.json`` (media bucket: players). Idempotent.

``--check`` also runs the S3 calls the pipeline depends on against the server: a presigned
multipart upload (as the dashboard does it, with a CORS preflight), a ranged presigned GET (what
FFmpeg reads), listing and batch delete.
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from pathlib import Path

import boto3
import requests
from botocore.config import Config
from botocore.exceptions import ClientError

REPO = Path(__file__).resolve().parents[2]
ENDPOINT = os.environ.get("AWS_S3_ENDPOINT_URL", "http://127.0.0.1:9000")
SOURCE = os.environ.get("S3_BUCKET_SOURCE", "vs-source")
MEDIA = os.environ.get("S3_BUCKET_MEDIA", "vs-media")


def client() -> object:
    return boto3.client(
        "s3",
        endpoint_url=ENDPOINT,
        region_name=os.environ.get("AWS_S3_REGION_NAME", "us-east-1"),
        aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID", "minioadmin"),
        aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY", "minioadmin"),
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def cors(name: str, extra_origins: list[str]) -> dict[str, object]:
    rules = json.loads((REPO / "infra" / "minio" / name).read_text(encoding="utf-8"))
    for rule in rules["CORSRules"]:
        if "*" not in rule["AllowedOrigins"]:
            rule["AllowedOrigins"] = sorted({*rule["AllowedOrigins"], *extra_origins})
    return rules


def dashboard_origins() -> list[str]:
    """The dashboard's origin (DASHBOARD_URL, set by start.ps1), as localhost and 127.0.0.1."""
    dashboard = os.environ.get("DASHBOARD_URL", "http://localhost:5173/app")
    origin = "/".join(dashboard.split("/")[:3])
    return sorted({origin, origin.replace("//localhost:", "//127.0.0.1:")})


def init() -> None:
    s3 = client()
    origins = dashboard_origins()
    for bucket, rules in (
        (SOURCE, cors("cors.json", origins)),
        (MEDIA, cors("cors-media.json", [])),
    ):
        try:
            s3.create_bucket(Bucket=bucket)  # type: ignore[attr-defined]
            print(f"created bucket {bucket}")
        except ClientError as exc:
            if exc.response["Error"]["Code"] not in (
                "BucketAlreadyOwnedByYou",
                "BucketAlreadyExists",
            ):
                raise
            print(f"bucket {bucket} exists")
        s3.put_bucket_cors(Bucket=bucket, CORSConfiguration=rules)  # type: ignore[attr-defined]
        print(f"CORS set on {bucket}")


def check() -> None:
    s3: object = client()
    key = f"_check/{uuid.uuid4().hex}.bin"
    origin = dashboard_origins()[-1]
    part = os.urandom(5 * 1024 * 1024)
    upload = s3.create_multipart_upload(Bucket=SOURCE, Key=key, ContentType="video/mp4")  # type: ignore[attr-defined]
    upload_id = upload["UploadId"]
    url = s3.generate_presigned_url(  # type: ignore[attr-defined]
        "upload_part",
        Params={"Bucket": SOURCE, "Key": key, "UploadId": upload_id, "PartNumber": 1},
        ExpiresIn=600,
    )
    pre = requests.options(
        url,
        headers={"Origin": origin, "Access-Control-Request-Method": "PUT"},
        timeout=10,
    )
    allowed = pre.headers.get("Access-Control-Allow-Origin")
    assert pre.status_code in (200, 204), pre.status_code
    assert allowed in (origin, "*"), pre.headers
    put = requests.put(url, data=part, headers={"Origin": origin}, timeout=60)
    assert put.status_code == 200, (put.status_code, put.text[:300])
    etag = put.headers.get("ETag")
    assert etag, "no ETag on the part upload"
    assert "etag" in put.headers.get("Access-Control-Expose-Headers", "").lower(), put.headers
    s3.complete_multipart_upload(  # type: ignore[attr-defined]
        Bucket=SOURCE,
        Key=key,
        UploadId=upload_id,
        MultipartUpload={"Parts": [{"PartNumber": 1, "ETag": etag}]},
    )
    get_url = s3.generate_presigned_url(  # type: ignore[attr-defined]
        "get_object", Params={"Bucket": SOURCE, "Key": key}, ExpiresIn=600
    )
    ranged = requests.get(get_url, headers={"Range": "bytes=100-199"}, timeout=10)
    assert ranged.status_code == 206, ranged.status_code
    assert ranged.content == part[100:200]
    media = requests.get(get_url, headers={"Origin": "null"}, timeout=10)
    assert media.status_code == 200
    listed = s3.list_objects_v2(Bucket=SOURCE, Prefix="_check/")  # type: ignore[attr-defined]
    assert any(o["Key"] == key for o in listed.get("Contents", []))
    s3.delete_objects(Bucket=SOURCE, Delete={"Objects": [{"Key": key}]})  # type: ignore[attr-defined]
    try:
        s3.head_object(Bucket=SOURCE, Key=key)  # type: ignore[attr-defined]
        raise AssertionError("object still there after delete")
    except ClientError:
        pass
    print("S3 check passed: presigned multipart + CORS, ranged GET, list, delete")


if __name__ == "__main__":
    init()
    if "--check" in sys.argv[1:]:
        check()

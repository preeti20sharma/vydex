"""Cached reads for the session-start hot path (``POST /v1/playback/session``).

A session start used to read the content keys, the seek-thumbnail flag, captions, chapters and
the player profile from the database every time. They change rarely, so they are cached here:

- **Content keys** per video version. Rows are written by packaging before a video turns Ready
  and never change for that version (re-packaging makes a new version), so no invalidation is
  needed.
- **Captions, chapters and the thumbnail flag** per video version, behind a per-video
  generation counter. Saving or deleting a ``Subtitle``, ``Chapter`` or ``MediaFile`` bumps it
  (signals below); code paths that bypass signals (``QuerySet.update``, ``bulk_create``) call
  :func:`invalidate_video` themselves.
- **Player profiles** per organization, behind a per-organization generation counter bumped by
  every ``PlayerProfile`` save or delete.

Entries also expire after ``TTL`` seconds, as a backstop.
"""

from __future__ import annotations

from typing import Any

from django.core.cache import cache
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.license.models import ContentKey
from apps.videos.models import Chapter, FileKind, MediaFile, Subtitle

from .models import PlayerProfile

TTL = 300
KEY_FIELDS = ("package", "kid", "wrapping", "version", "video_id")


def _generation(name: str) -> int:
    return int(cache.get(name) or 0)


def _bump(name: str) -> None:
    if not cache.add(name, 1, None):
        try:
            cache.incr(name)
        except ValueError:  # evicted between add and incr
            cache.set(name, 1, None)


# ----------------------------------------------------------------------------- content keys


def content_keys(video_pk: int, version: int) -> list[ContentKey]:
    """The video version's key rows (unsaved copies when cached), only ``KEY_FIELDS`` loaded."""
    key = f"pb:keys:{video_pk}:{version}"
    cached = cache.get(key)
    if cached is None:
        rows = list(
            ContentKey.unscoped.filter(video_id=video_pk, version=version).values_list(*KEY_FIELDS)
        )
        if rows:  # never cache "no keys": packaging may still be writing them
            cache.set(key, rows, TTL)
        cached = rows
    return [ContentKey(**dict(zip(KEY_FIELDS, row, strict=True))) for row in cached]


# ----------------------------------------------------------------------------- video extras


def _video_gen_key(video_pk: int) -> str:
    return f"pb:video-gen:{video_pk}"


def invalidate_video(video_pk: int) -> None:
    _bump(_video_gen_key(video_pk))


def video_extras(video_pk: int, version: int) -> dict[str, Any]:
    """``{"sprites": bool, "captions": [...], "chapters": [...]}`` for a session response."""
    key = f"pb:extras:{video_pk}:{version}:{_generation(_video_gen_key(video_pk))}"
    cached = cache.get(key)
    if cached is not None:
        return dict(cached)
    extras = {
        "sprites": MediaFile.unscoped.filter(
            video_id=video_pk, version=version, kind=FileKind.SPRITE_VTT
        ).exists(),
        "captions": [
            {"id": pk, "language": language, "label": label, "default": is_default}
            for pk, language, label, is_default in Subtitle.unscoped.filter(
                video_id=video_pk, enabled=True, status=Subtitle.Status.READY
            )
            .order_by("-is_default", "label")
            .values_list("pk", "language", "label", "is_default")
        ],
        "chapters": [
            {"start": start, "title": title}
            for start, title in Chapter.unscoped.filter(video_id=video_pk)
            .order_by("start")
            .values_list("start", "title")
        ],
    }
    cache.set(key, extras, TTL)
    return extras


# ----------------------------------------------------------------------------- player profiles


def _profiles_gen_key(org_id: Any) -> str:
    return f"pb:profiles-gen:{org_id}"


def profiles(org_id: Any) -> dict[str, Any]:
    """``{"default": pk | None, "options": {pk: options}}`` for the organization."""
    key = f"pb:profiles:{org_id}:{_generation(_profiles_gen_key(org_id))}"
    cached = cache.get(key)
    if cached is not None:
        return dict(cached)
    found: dict[str, Any] = {"default": None, "options": {}}
    for pk, is_default, options in PlayerProfile.unscoped.filter(
        organization_id=org_id
    ).values_list("pk", "is_default", "options"):
        found["options"][pk] = options or {}
        if is_default:
            found["default"] = pk
    cache.set(key, found, TTL)
    return found


# ----------------------------------------------------------------------------- invalidation


@receiver([post_save, post_delete], sender=Subtitle)
@receiver([post_save, post_delete], sender=Chapter)
@receiver([post_save, post_delete], sender=MediaFile)
def _video_changed(sender: Any, instance: Any, **kwargs: Any) -> None:
    if instance.video_id:
        invalidate_video(instance.video_id)


@receiver([post_save, post_delete], sender=PlayerProfile)
def _profile_changed(sender: Any, instance: PlayerProfile, **kwargs: Any) -> None:
    _bump(_profiles_gen_key(instance.organization_id))

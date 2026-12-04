"""Video lifecycle signals. Webhooks (phase 6) and usage metering (phase 9) subscribe to these.

Every signal is sent with ``sender=Video`` and ``video=<Video>``; the caption signals also send
``subtitle=<Subtitle>``.
"""

from django.dispatch import Signal

video_uploaded = Signal()
video_processing = Signal()
video_ready = Signal()
video_failed = Signal()
video_updated = Signal()
video_deleted = Signal()
poster_uploaded = Signal()
caption_uploaded = Signal()
caption_generated = Signal()

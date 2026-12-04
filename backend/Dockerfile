# syntax=docker/dockerfile:1.7
# Build from the repository root so brand.json is available:
#   docker build -f backend/Dockerfile --target web .
#   docker build -f backend/Dockerfile --target worker-media .
#   docker build -f backend/Dockerfile --target worker-captions .
#   docker build -f backend/Dockerfile --target live .

ARG PYTHON_VERSION=3.12
ARG MEDIAMTX_IMAGE=bluenviron/mediamtx:1

# MediaMTX binary for the live image (open source, MIT).
FROM ${MEDIAMTX_IMAGE} AS mediamtx

# ---------------------------------------------------------------- dependencies (cached layer)
FROM python:${PYTHON_VERSION}-slim AS deps
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends libpq5 curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/pyproject.toml ./
# Install only third-party dependencies: stub the packages, install, then drop the project itself.
RUN mkdir -p config apps workers \
 && touch config/__init__.py apps/__init__.py workers/__init__.py \
 && pip install . \
 && pip uninstall -y vaultstream-backend \
 && rm -rf config apps workers build *.egg-info

# ---------------------------------------------------------------- web / license / default workers
FROM deps AS web
RUN useradd --create-home --uid 10001 app
COPY brand.json /app/brand.json
COPY plans.json /app/plans.json
COPY --chown=app:app backend/ /app/
ENV DJANGO_SETTINGS_MODULE=config.settings.prod
RUN DJANGO_SECRET_KEY=build-only PLAYBACK_INFO_SIGNING_KEY=build-only \
    python manage.py collectstatic --noinput
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD curl -fsS http://localhost:8000/healthz || exit 1
CMD ["gunicorn", "config.asgi:application", "-k", "uvicorn_worker.UvicornWorker", \
     "--bind", "0.0.0.0:8000", "--workers", "4", "--access-logfile", "-"]

# ---------------------------------------------------------------- media worker (FFmpeg 7 + Shaka Packager)
FROM web AS worker-media
USER root
ARG SHAKA_PACKAGER_VERSION=v3.4.2
COPY --from=mwader/static-ffmpeg:7.1 /ffmpeg /ffprobe /usr/local/bin/
ADD --chmod=755 https://github.com/shaka-project/shaka-packager/releases/download/${SHAKA_PACKAGER_VERSION}/packager-linux-x64 /usr/local/bin/packager
USER app
CMD ["celery", "-A", "config", "worker", "-Q", "media,packaging", "-c", "2", "--loglevel", "INFO"]

# ---------------------------------------------------------------- caption worker (faster-whisper, CPU)
FROM worker-media AS worker-captions
USER root
RUN pip install "faster-whisper>=1.1,<2"
ENV CAPTIONS_ENABLED=true HF_HOME=/home/app/.cache/huggingface
USER app
CMD ["celery", "-A", "config", "worker", "-Q", "captions", "-c", "1", "--loglevel", "INFO"]

# ---------------------------------------------------------------- live ingest (MediaMTX + the transcoder)
# MediaMTX takes RTMP/SRT; for each broadcast it runs `python -m workers.live run` (FFmpeg ABR
# ladder -> AES-128 fMP4 HLS -> media bucket) in this same container. See workers/live.py.
FROM worker-media AS live
USER root
COPY --from=mediamtx /mediamtx /usr/local/bin/mediamtx
COPY infra/mediamtx/mediamtx.yml /mediamtx.yml
COPY --chmod=755 infra/mediamtx/entrypoint.sh /usr/local/bin/live-entrypoint
COPY --chmod=755 infra/mediamtx/hook.sh /usr/local/bin/live-hook
USER app
WORKDIR /app
EXPOSE 1935 8890/udp 9997
HEALTHCHECK --interval=30s --timeout=3s CMD curl -fsS http://localhost:9997/v3/paths/list || exit 1
ENTRYPOINT ["live-entrypoint"]
CMD []

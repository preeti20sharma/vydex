/**
 * Notifications WebSocket (`/ws/notifications/`, Django Channels). One connection per tab while
 * signed in; reconnects with backoff. `video.progress` events patch the cached library and the
 * upload panel so processing progress moves without polling. `live.status` and `live.health` events
 * patch the Live pages' cached stream and health data.
 */
import { useEffect } from 'react';

import type { VideoDetail, VideoPage, VideoStatus } from './api';
import { applyLiveEvent, isLiveEvent } from './live';
import { queryClient } from './queries';
import { useUploads } from './uploads';
import { invalidateLibrary, videoKeys } from './videos';

interface VideoProgressEvent {
  type: 'video.progress';
  videoId: string;
  status: VideoStatus;
  progress: number;
  posterChanged?: boolean;
}

type Event = VideoProgressEvent | { type: string };

let refreshTimer: ReturnType<typeof setTimeout> | undefined;

/** Status changes can move a video between filtered lists; refresh, at most twice a second. */
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void invalidateLibrary(queryClient), 500);
}

export function applyVideoProgress(event: VideoProgressEvent) {
  const patch = <T extends { id: string; status: VideoStatus; progress: number }>(v: T): T =>
    v.id === event.videoId ? { ...v, status: event.status, progress: event.progress } : v;

  let statusChanged = event.posterChanged === true;
  queryClient.setQueriesData<VideoPage>({ queryKey: ['videos', 'list'] }, (page) => {
    if (!page) return page;
    const before = page.results.find((v) => v.id === event.videoId);
    if (before && before.status !== event.status) statusChanged = true;
    return { ...page, results: page.results.map(patch) };
  });
  queryClient.setQueryData<VideoDetail>(videoKeys.detail(event.videoId), (video) => {
    if (video && video.status !== event.status) statusChanged = true;
    return video ? patch(video) : video;
  });
  useUploads.getState().onVideoProgress(event.videoId, event.status, event.progress);
  if (statusChanged || event.status === 'ready' || event.status === 'failed') refreshSoon();
}

export function handleMessage(raw: string) {
  let event: Event;
  try {
    event = JSON.parse(raw) as Event;
  } catch {
    return;
  }
  if (event.type === 'video.progress') applyVideoProgress(event as VideoProgressEvent);
  else if (isLiveEvent(event)) applyLiveEvent(queryClient, event);
}

export function useRealtime(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return;
    let socket: WebSocket | null = null;
    let attempt = 0;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;

    const connect = () => {
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${window.location.host}/ws/notifications/`);
      socket.onopen = () => {
        attempt = 0;
        ping = setInterval(() => socket?.send(JSON.stringify({ type: 'ping' })), 25_000);
      };
      socket.onmessage = (e) => handleMessage(String(e.data));
      socket.onclose = (e) => {
        clearInterval(ping);
        if (closed || e.code === 4401) return; // signed out
        attempt += 1;
        retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(ping);
      socket?.close();
    };
  }, [enabled]);
}

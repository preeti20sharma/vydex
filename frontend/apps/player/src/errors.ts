/** Headings for the error overlay: a live stream that isn't on reads differently from a video. */
const LIVE_TITLES: Record<string, string> = {
  stream_not_live: 'This stream hasn’t started yet',
  stream_scheduled: 'This stream hasn’t started yet',
  stream_ended: 'This stream has ended',
  viewer_limit: 'This stream is full',
  stream_unavailable: 'Stream unavailable',
  sample_stream: 'This is a sample stream',
};

export function errorTitle(code: string, live = false): string {
  return LIVE_TITLES[code] ?? (live ? 'Stream unavailable' : 'Video unavailable');
}

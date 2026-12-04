/** "Share this test" links for the player test tools: the stream URL travels in `?src=`. */

export const SHARE_PARAM = 'src';

/** True for absolute http(s) URLs, the only kind a player test will load. */
export function isStreamUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** The page URL with the stream in its query string, e.g. `https://site/tools/hls-player-test/?src=…`. */
export function buildShareUrl(pageUrl: string, streamUrl: string): string {
  const url = new URL(pageUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set(SHARE_PARAM, streamUrl.trim());
  return url.toString();
}

/** The stream URL from a query string (`?src=…`), or null when it is missing or not http(s). */
export function readShareSrc(search: string): string | null {
  const value = new URLSearchParams(search).get(SHARE_PARAM);
  return value && isStreamUrl(value) ? value.trim() : null;
}

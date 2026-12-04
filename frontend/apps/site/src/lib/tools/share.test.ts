import { describe, expect, it } from 'vitest';

import { buildShareUrl, isStreamUrl, readShareSrc } from './share';

const page = 'https://example.test/tools/hls-player-test/';

describe('share links', () => {
  it('puts the stream URL in ?src= and reads it back unchanged', () => {
    const stream = 'https://cdn.example.test/live/master.m3u8?token=a b&x=1#frag';
    const shared = buildShareUrl(page, stream);
    expect(shared.startsWith(`${page}?src=`)).toBe(true);
    // Everything that would break a query string is encoded.
    expect(shared).not.toContain('&x=1');
    expect(readShareSrc(new URL(shared).search)).toBe(stream);
  });

  it('replaces an existing query and drops the fragment of the page', () => {
    const shared = buildShareUrl(`${page}?src=old&utm=1#stats`, 'https://a.test/b.mpd');
    expect(shared).toBe(`${page}?src=https%3A%2F%2Fa.test%2Fb.mpd`);
  });

  it('trims whitespace around the stream URL', () => {
    expect(readShareSrc(new URL(buildShareUrl(page, '  https://a.test/x.m3u8 ')).search)).toBe(
      'https://a.test/x.m3u8',
    );
  });

  it('ignores a missing, empty or non-http src', () => {
    expect(readShareSrc('')).toBeNull();
    expect(readShareSrc('?src=')).toBeNull();
    expect(readShareSrc('?src=javascript%3Aalert(1)')).toBeNull();
    expect(readShareSrc('?src=%2Frelative%2Fpath.m3u8')).toBeNull();
    expect(readShareSrc('?other=https%3A%2F%2Fa.test')).toBeNull();
  });

  it('accepts only absolute http(s) URLs', () => {
    expect(isStreamUrl('https://a.test/x.m3u8')).toBe(true);
    expect(isStreamUrl('http://a.test/x.mpd')).toBe(true);
    expect(isStreamUrl('ftp://a.test/x.mpd')).toBe(false);
    expect(isStreamUrl('data:text/plain,hi')).toBe(false);
    expect(isStreamUrl('not a url')).toBe(false);
  });
});

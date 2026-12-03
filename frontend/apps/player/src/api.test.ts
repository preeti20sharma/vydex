import { describe, expect, it, vi } from 'vitest';

import { PlaybackError, startSession, withCdnQuery } from './api';

const params = { otp: 'o'.repeat(32), playbackInfo: 'a.b', player: '7' };

describe('startSession', () => {
  it('posts the OTP with where the player is embedded', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ sessionToken: 't' }), { status: 200 }));
    await startSession(params, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/v1/playback/session');
    expect(init.credentials).toBe('omit');
    expect(JSON.parse(init.body as string)).toMatchObject({
      otp: params.otp,
      playbackInfo: 'a.b',
      player: '7',
      ancestorOrigins: [],
    });
  });

  it('turns refusals into errors people can read', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'domain_not_allowed',
          message: "This video can't be played on this website.",
        }),
        { status: 403 },
      ),
    );
    await expect(startSession(params, fetchImpl)).rejects.toMatchObject({
      code: 'domain_not_allowed',
      message: "This video can't be played on this website.",
    });
    const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(startSession(params, offline)).rejects.toBeInstanceOf(PlaybackError);
  });
});

describe('withCdnQuery', () => {
  const session = {
    sources: {
      mode: 'cdn' as const,
      dash: null,
      hls: null,
      thumbnails: null,
      cdnBase: 'https://cdn.example/orgs/1/videos/2/v1/',
      cdnQuery: 'Policy=p&Signature=s&Key-Pair-Id=k',
    },
  };
  it('signs only CDN URLs, once', () => {
    const url = 'https://cdn.example/orgs/1/videos/2/v1/dash/1.m4s';
    expect(withCdnQuery(url, session)).toBe(`${url}?Policy=p&Signature=s&Key-Pair-Id=k`);
    expect(withCdnQuery(withCdnQuery(url, session), session)).toBe(withCdnQuery(url, session));
    expect(withCdnQuery('https://license.example/v1/clearkey', session)).toBe(
      'https://license.example/v1/clearkey',
    );
  });
});

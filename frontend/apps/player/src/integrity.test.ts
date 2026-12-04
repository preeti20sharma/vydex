import { describe, expect, it, vi } from 'vitest';

import { reportIntegrity } from './integrity';

describe('reportIntegrity', () => {
  it('sends the verdict with the session token and returns the server verdict', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ verdict: 'unverified', provider: 'play_integrity' }), {
        status: 200,
      }),
    );
    const answer = await reportIntegrity(
      'session-token',
      { platform: 'android', token: 'verdict', appId: 'com.example.app' },
      fetchImpl,
    );
    expect(answer).toEqual({ verdict: 'unverified', provider: 'play_integrity' });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toMatch(/\/v1\/playback\/integrity$/);
    expect(init.headers.Authorization).toBe('Bearer session-token');
    expect(JSON.parse(init.body)).toEqual({
      platform: 'android',
      token: 'verdict',
      appId: 'com.example.app',
    });
  });

  it('refuses bad input without calling the server, and reports failures', async () => {
    const fetchImpl = vi.fn();
    expect(await reportIntegrity('t', { platform: 'windows', token: 'x' }, fetchImpl)).toEqual({
      verdict: 'error',
      provider: null,
    });
    expect(await reportIntegrity('t', { platform: 'ios', token: '' }, fetchImpl)).toEqual({
      verdict: 'error',
      provider: null,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    fetchImpl.mockResolvedValue(new Response('{"code":"session_invalid"}', { status: 401 }));
    expect((await reportIntegrity('t', { platform: 'ios', token: 'a' }, fetchImpl)).verdict).toBe(
      'error',
    );
  });
});

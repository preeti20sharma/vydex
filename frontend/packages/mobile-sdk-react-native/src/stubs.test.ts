import { describe, expect, it, vi } from 'vitest';

import { NotImplementedError } from './errors';
import { requestVerdict, sendIntegrityVerdict } from './integrity';
import { createNativePlayer, nativePlayerSupport } from './native';
import { deleteDownload, download, listDownloads, offlineSupport, rentalExpiry } from './offline';

describe('offline and native surfaces', () => {
  it('reject with a clear NotImplementedError', async () => {
    for (const call of [
      () => download('otp', 'info'),
      () => listDownloads(),
      () => deleteDownload('d1'),
      () => rentalExpiry('d1'),
      () => createNativePlayer({ otp: 'otp', playbackInfo: 'info' }),
    ]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NotImplementedError);
      expect((error as NotImplementedError).code).toBe('not_implemented');
      expect((error as Error).message).toMatch(/not available in this preview SDK/);
    }
    expect(offlineSupport.available).toBe(false);
    expect(nativePlayerSupport.available).toBe(false);
  });
});

describe('integrity', () => {
  it('sends a verdict to the backend with the session token', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ verdict: 'unverified', provider: 'app_attest' })),
      );
    const result = await sendIntegrityVerdict(
      {
        sessionToken: 'tok',
        platform: 'ios',
        token: 'assertion',
        appId: 'com.example',
        apiUrl: 'https://api.example.com/',
      },
      fetchImpl,
    );
    expect(result.verdict).toBe('unverified');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/v1/playback/integrity');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({
      platform: 'ios',
      token: 'assertion',
      appId: 'com.example',
    });
  });

  it('reports a refused verdict as an error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'session_invalid', message: 'expired' }), {
        status: 401,
      }),
    );
    const result = await sendIntegrityVerdict(
      { sessionToken: 'tok', platform: 'android', token: 't' },
      fetchImpl,
    );
    expect(result).toEqual({ verdict: 'error', provider: null, message: 'expired' });
  });

  it('asks the app for a verdict and hands it to the player', async () => {
    const send = vi.fn();
    const states: string[] = [];
    await requestVerdict(
      async () => ({ platform: 'android', token: 'verdict' }),
      send,
      (s) => states.push(s.status),
    );
    expect(send).toHaveBeenCalledWith({ platform: 'android', token: 'verdict' });
    expect(states).toEqual(['requesting', 'sent']);

    const failed: string[] = [];
    await requestVerdict(
      async () => {
        throw new Error('Play Integrity unavailable');
      },
      send,
      (s) => failed.push(`${s.status}:${s.error ?? ''}`),
    );
    expect(failed).toEqual(['requesting:', 'error:Play Integrity unavailable']);
  });
});

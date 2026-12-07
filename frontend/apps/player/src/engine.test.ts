import { describe, expect, it } from 'vitest';

import type { Session, SessionDrm } from './api';
import { chooseDrm, drmConfig, KEY_SYSTEMS, manifestConfig } from './engine';

const DRM: SessionDrm = {
  provider: 'mock',
  systems: ['widevine', 'playready', 'fairplay'],
  licenseUrls: {
    widevine: 'http://lic/v1/widevine',
    playready: 'http://lic/v1/playready',
    fairplay: 'http://lic/v1/fairplay',
  },
  fairplayCertificateUrl: 'http://lic/v1/fairplay/certificate',
  offline: { allowed: false, rentalSeconds: 0 },
};

function session(drm: SessionDrm | undefined, isLive = false) {
  return {
    drm,
    isLive,
    license: { clearkey: 'http://lic/v1/clearkey', keyBase: 'http://lic/v1/keys/' },
    sources: {
      mode: 'proxy',
      dash: 'http://api/dash/manifest.mpd',
      hls: 'http://api/hls/master.m3u8',
      cdnBase: null,
      cdnQuery: null,
      thumbnails: null,
    },
  } satisfies Pick<Session, 'drm' | 'isLive' | 'license' | 'sources'>;
}

const browser =
  (...systems: string[]) =>
  async (keySystem: string) =>
    systems.includes(keySystem);

describe('chooseDrm', () => {
  it('plays the Encrypted tier when the session has no DRM', async () => {
    expect(await chooseDrm(session(undefined), browser(KEY_SYSTEMS.widevine))).toBeNull();
    expect(
      await chooseDrm(session({ ...DRM, systems: [] }), browser(KEY_SYSTEMS.widevine)),
    ).toBeNull();
    expect(await chooseDrm(session(DRM, true), browser(KEY_SYSTEMS.widevine))).toBeNull();
  });

  it('prefers Widevine and PlayReady on DASH', async () => {
    const choice = await chooseDrm(
      session(DRM),
      browser(KEY_SYSTEMS.widevine, KEY_SYSTEMS.playready, KEY_SYSTEMS.fairplay),
    );
    expect(choice).toEqual({
      manifest: 'http://api/dash/manifest.mpd',
      servers: {
        'com.widevine.alpha': 'http://lic/v1/widevine',
        'com.microsoft.playready': 'http://lic/v1/playready',
      },
      certificateUri: null,
    });
  });

  it('uses FairPlay on HLS when that is all the browser has, with the certificate', async () => {
    const choice = await chooseDrm(session(DRM), browser(KEY_SYSTEMS.fairplay));
    expect(choice).toEqual({
      manifest: 'http://api/hls/master.m3u8',
      servers: { 'com.apple.fps': 'http://lic/v1/fairplay' },
      certificateUri: 'http://lic/v1/fairplay/certificate',
    });
    expect(drmConfig(choice as Exclude<typeof choice, 'unsupported' | null>, session(DRM))).toEqual(
      {
        servers: { 'com.apple.fps': 'http://lic/v1/fairplay' },
        advanced: {
          'com.apple.fps': { serverCertificateUri: 'http://lic/v1/fairplay/certificate' },
        },
      },
    );
  });

  it('does not offer FairPlay the session does not list (a plan without it)', async () => {
    const noFairPlay = { ...DRM, systems: ['widevine', 'playready'] as SessionDrm['systems'] };
    expect(await chooseDrm(session(noFairPlay), browser(KEY_SYSTEMS.fairplay))).toBe('unsupported');
  });

  it('reports a browser with none of the systems', async () => {
    expect(await chooseDrm(session(DRM), browser('org.w3.clearkey'))).toBe('unsupported');
  });

  it('configures ClearKey for the Encrypted tier', () => {
    expect(drmConfig(null, session(undefined))).toEqual({
      servers: { 'org.w3.clearkey': 'http://lic/v1/clearkey' },
    });
  });
});

describe('manifestConfig', () => {
  it('keeps retrying a live playlist that is not uploaded yet', () => {
    const live = manifestConfig({ isLive: true }).retryParameters;
    expect(live.maxAttempts).toBeGreaterThanOrEqual(6);
    // Total wait before giving up: about 20 s, longer than the gap between `live` and the first
    // playlist upload.
    const base = live.baseDelay ?? 1000;
    const factor = live.backoffFactor ?? 2;
    let total = 0;
    for (let i = 0; i < live.maxAttempts - 1; i += 1) total += base * factor ** i;
    expect(total).toBeGreaterThan(15000);
  });

  it('leaves VOD at a few attempts', () => {
    expect(manifestConfig({ isLive: false }).retryParameters.maxAttempts).toBe(3);
  });
});

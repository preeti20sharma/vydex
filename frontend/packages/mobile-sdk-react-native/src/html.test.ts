import { describe, expect, it } from 'vitest';

import { parseBridgeMessage, commandScript } from './bridge';
import { escapeHtml, playerHtml, playerSrc, scriptJson } from './html';

const OPTIONS = {
  otp: 'otp-123',
  playbackInfo: 'info.sig',
  playerUrl: 'https://player.example.com/',
};

describe('player page', () => {
  it('builds the same iframe URL a web embed uses, with the profile and theme', () => {
    const src = playerSrc({
      ...OPTIONS,
      player: 7,
      primaryColor: '#FF0000',
      autoplay: true,
      startTime: 30,
      ccLanguage: 'en',
    });
    const url = new URL(src);
    expect(url.origin + url.pathname).toBe('https://player.example.com/v1/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      otp: 'otp-123',
      playbackInfo: 'info.sig',
      player: '7',
      primaryColor: '#FF0000',
      autoplay: '1',
      t: '30',
      ccLanguage: 'en',
    });
  });

  it('loads player.js from the player host and forwards every event', () => {
    const html = playerHtml(OPTIONS);
    expect(html).toContain('src="https://player.example.com/v1/player.js"');
    expect(html).toContain('allow="encrypted-media; autoplay; fullscreen; picture-in-picture"');
    expect(html).toContain('"ready","play","pause","timeupdate","ended","error","qualitychange"');
    expect(html).toContain('window.ReactNativeWebView');
  });

  it('escapes what goes into the page', () => {
    const html = playerHtml({ ...OPTIONS, otp: '"><script>alert(1)</script>' });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    expect(scriptJson('</script>')).toBe('"\\u003c/script\\u003e"');
    expect(scriptJson('a\u2028b')).toBe('"a\\u2028b"');
  });
});

describe('bridge', () => {
  it('accepts only our messages and known events', () => {
    const ok = JSON.stringify({ source: 'vaultstream-sdk', event: 'ready', data: { duration: 9 } });
    expect(parseBridgeMessage(ok)).toEqual({ event: 'ready', data: { duration: 9 } });
    expect(parseBridgeMessage('not json')).toBeNull();
    expect(parseBridgeMessage(JSON.stringify({ source: 'other', event: 'ready' }))).toBeNull();
    expect(
      parseBridgeMessage(JSON.stringify({ source: 'vaultstream-sdk', event: 'steal' })),
    ).toBeNull();
    expect(parseBridgeMessage({ event: 'ready' })).toBeNull();
  });

  it('turns commands into player.js calls', () => {
    expect(commandScript({ type: 'play' })).toContain('p.play()');
    expect(commandScript({ type: 'seek', time: 12.5 })).toContain('p.seek(12.5)');
    expect(commandScript({ type: 'setQuality', height: 'auto' })).toContain("p.setQuality('auto')");
    expect(commandScript({ type: 'setQuality', height: 720 })).toContain('p.setQuality(720)');
    const integrity = commandScript({
      type: 'integrity',
      platform: 'android',
      token: '</script>tok',
    });
    expect(integrity).toContain('p.reportIntegrity({"platform":"android"');
    expect(integrity).not.toContain('</script>');
    expect(integrity.endsWith('true;')).toBe(true);
  });
});

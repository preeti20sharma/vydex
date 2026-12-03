/** Parses the iframe URL contract: ?otp=...&playbackInfo=... plus optional display params. */
export interface PlayerParams {
  otp: string;
  playbackInfo: string;
  primaryColor?: string;
  ccLanguage?: string;
  autoplay: boolean;
  controls: 'on' | 'off' | 'native';
  loop: boolean;
  litemode: boolean;
  theme?: string;
  player?: string;
  startTime?: number;
  speed?: number;
}

export type ParseResult = { ok: true; params: PlayerParams } | { ok: false; error: string };

const HEX = /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i;
const OTP = /^[A-Za-z0-9_-]{16,512}$/;
// base64url(JSON) + "." + base64url(HMAC)
const PLAYBACK_INFO = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const flag = (v: string | null) => v === '1' || v === 'true' || v === 'on';

export function parsePlayerParams(search: string): ParseResult {
  const q = new URLSearchParams(search);
  const otp = q.get('otp') ?? '';
  const playbackInfo = q.get('playbackInfo') ?? '';
  if (!OTP.test(otp))
    return { ok: false, error: 'This video link is missing or has an invalid OTP.' };
  if (playbackInfo.length > 4096 || !PLAYBACK_INFO.test(playbackInfo))
    return { ok: false, error: 'This video link is missing playback info.' };

  const controls = q.get('controls');
  const color = q.get('primaryColor');
  const t = Number(q.get('t'));
  const speed = Number(q.get('speed'));

  return {
    ok: true,
    params: {
      otp,
      playbackInfo,
      primaryColor:
        color && HEX.test(color) ? (color.startsWith('#') ? color : `#${color}`) : undefined,
      ccLanguage: q.get('ccLanguage') ?? undefined,
      autoplay: flag(q.get('autoplay')),
      controls: controls === 'off' || controls === 'native' ? controls : 'on',
      loop: flag(q.get('loop')),
      litemode: flag(q.get('litemode')),
      theme: q.get('theme') ?? undefined,
      player: q.get('player') ?? undefined,
      startTime: Number.isFinite(t) && t > 0 ? t : undefined,
      speed: Number.isFinite(speed) && speed >= 0.25 && speed <= 4 ? speed : undefined,
    },
  };
}

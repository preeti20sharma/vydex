/**
 * The page the WebView loads: the web player in an iframe, controlled through the hosted
 * `player.js`, with every player event forwarded to React Native. Load it with
 * `source={{ html, baseUrl }}`: `baseUrl` is the site the player believes it is embedded on, so
 * it must be on the video's domain whitelist (or the OTP must have none).
 */
import { PLAYER_GLOBAL } from './brand';

export interface PlayerPageOptions {
  otp: string;
  playbackInfo: string;
  /** Player host, e.g. https://player.example.com (no trailing slash needed). */
  playerUrl: string;
  /** Player profile id (Player studio): the same profile drives the web player and the SDKs. */
  player?: string | number;
  /** Theme and display options, as the web player's URL parameters. */
  primaryColor?: string;
  autoplay?: boolean;
  controls?: 'on' | 'off' | 'native';
  startTime?: number;
  speed?: number;
  ccLanguage?: string;
  /** Player events forwarded to the app; default all of them. */
  events?: readonly string[];
}

export const PLAYER_EVENTS = [
  'ready',
  'play',
  'pause',
  'timeupdate',
  'ended',
  'error',
  'qualitychange',
  'integrity',
] as const;

/** The iframe URL, with the same parameters a web embed uses. */
export function playerSrc(options: PlayerPageOptions): string {
  const base = options.playerUrl.replace(/\/+$/, '');
  const query = new URLSearchParams({ otp: options.otp, playbackInfo: options.playbackInfo });
  if (options.player !== undefined && options.player !== '') {
    query.set('player', String(options.player));
  }
  if (options.primaryColor) query.set('primaryColor', options.primaryColor);
  if (options.autoplay) query.set('autoplay', '1');
  if (options.controls) query.set('controls', options.controls);
  if (options.startTime && options.startTime > 0) query.set('t', String(options.startTime));
  if (options.speed && options.speed > 0) query.set('speed', String(options.speed));
  if (options.ccLanguage) query.set('ccLanguage', options.ccLanguage);
  return `${base}/v1/?${query.toString()}`;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!);
}

/** JSON safe to put inside a <script> element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** The bridge message the page posts to React Native. */
export interface BridgeMessage {
  source: 'vaultstream-sdk';
  event: string;
  data: Record<string, unknown>;
}

export function playerHtml(options: PlayerPageOptions): string {
  const src = playerSrc(options);
  const sdk = `${options.playerUrl.replace(/\/+$/, '')}/v1/player.js`;
  const events = options.events ?? PLAYER_EVENTS;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{border:0;width:100%;height:100%}</style>
</head>
<body>
<iframe id="player" src="${escapeHtml(src)}" allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
<script src="${escapeHtml(sdk)}"></script>
<script>
(function () {
  var native = window.ReactNativeWebView;
  function post(event, data) {
    if (native) native.postMessage(JSON.stringify({ source: 'vaultstream-sdk', event: event, data: data || {} }));
  }
  var global = window[${scriptJson(PLAYER_GLOBAL)}];
  if (!global) { post('error', { code: 'sdk_unavailable', message: 'player.js did not load.' }); return; }
  var player = global.getInstance(document.getElementById('player'));
  ${scriptJson(events)}.forEach(function (name) {
    player.on(name, function (data) { post(name, data); });
  });
  window.__vaultstream = player;
  post('bridge', {});
})();
</script>
</body>
</html>`;
}

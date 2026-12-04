/** Where the marketing site and docs live (set at build time; defaults suit local dev). */
export const SITE_URL =
  (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'http://localhost:3000';
export const DOCS_URL =
  (import.meta.env.VITE_DOCS_URL as string | undefined) ?? 'http://localhost:3001';
/** Pages on the docs site the dashboard links to (routes in apps/docs/docs). */
export const DOCS = {
  quickstart: '/quickstart',
  authentication: '/authentication',
  uploading: '/uploading',
  policies: '/otp-and-policies',
  webhooks: '/webhooks',
  rateLimits: '/rate-limits-and-idempotency',
  errors: '/errors',
  playerParameters: '/player-parameters',
  playerSdk: '/player-sdk',
  captions: '/captions-and-chapters',
  analytics: '/analytics',
  piracy: '/piracy-protection',
  accountSecurity: '/account-security',
  live: '/live-streaming',
  drm: '/drm',
  mobileSdks: '/mobile-sdks',
  wordpress: '/wordpress',
  lms: '/lms',
  apiReference: '/api',
} as const;

export function docsUrl(page: keyof typeof DOCS, hash = ''): string {
  return `${DOCS_URL.replace(/\/$/, '')}${DOCS[page]}${hash ? `#${hash}` : ''}`;
}

/** The public API customers' servers call (OTP requests). */
export const API_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000'
).replace(/\/$/, '');
/** Where the player iframe and player.js are served. */
export const PLAYER_URL = (
  (import.meta.env.VITE_PLAYER_URL as string | undefined) ?? 'http://localhost:5174'
).replace(/\/$/, '');
export const PLAYER_ORIGIN = new URL(PLAYER_URL).origin;

/** The player with no video: controls and watermark over a sample backdrop, for previews. */
export function demoPlayerUrl(playerId?: number | null): string {
  const query = new URLSearchParams({ demo: '1' });
  if (playerId) query.set('player', String(playerId));
  return `${PLAYER_URL}/v1/?${query.toString()}`;
}

/** Where the surfaces under test live. Defaults match the local dev servers in the README. */
import { fileURLToPath } from 'node:url';

const trim = (url: string) => url.replace(/\/+$/, '');

export const API_URL = trim(process.env.E2E_API_URL ?? 'http://localhost:8000');
/** The dashboard is served under /app, so this keeps the trailing path. */
export const DASHBOARD_URL = `${trim(process.env.E2E_DASHBOARD_URL ?? 'http://localhost:5173/app')}/`;
export const PLAYER_URL = trim(process.env.E2E_PLAYER_URL ?? 'http://localhost:5174');
export const SITE_URL = trim(process.env.E2E_SITE_URL ?? 'http://localhost:3000');

/** Accounts created by `python manage.py seed_demo`. */
export const DEMO_PASSWORD = 'vaultstream-demo-2026';
export const DEMO_OWNER = 'demo@vaultstream.dev';
export const DEMO_ANALYST = 'analyst@vaultstream.dev';

/** Signed-in browser state for the demo owner, written by the `setup` project. */
export const OWNER_STATE = fileURLToPath(new URL('../.auth/owner.json', import.meta.url));

/** A short unique suffix, so parallel projects and reruns never collide. */
export const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

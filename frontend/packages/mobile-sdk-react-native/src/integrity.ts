/**
 * App integrity verdicts (Play Integrity on Android, App Attest on iOS).
 *
 * Getting a verdict token needs a native module in your app (for example Google's Play Integrity
 * library and Apple's DeviceCheck framework); pass it as `getVerdict`. The token then goes to
 * `POST /v1/playback/integrity` with the playback session:
 *
 * - with the WebView player, through the player itself (`reportIntegrity`), which adds its
 *   session token: see `useAppIntegrity`;
 * - with your own session token (a future native player), with `sendIntegrityVerdict`.
 *
 * The server records each verdict as a security event. Until verification is set up (it needs
 * your Google Cloud project and Apple team credentials) the verdict is always `unverified`.
 */
import type { IntegrityPlatform } from '@vaultstream/player-sdk';

import { DEFAULT_API_URL } from './brand';

export interface IntegrityVerdict {
  platform: IntegrityPlatform;
  /** The platform's token: a Play Integrity token or an App Attest assertion. */
  token: string;
  /** Package name or bundle id. */
  appId?: string;
}

export type VerdictProvider = () => Promise<IntegrityVerdict>;

export interface IntegrityResult {
  verdict: 'unverified' | 'verified' | 'failed' | 'error' | string;
  provider: string | null;
  message?: string;
}

export async function sendIntegrityVerdict(
  input: IntegrityVerdict & { sessionToken: string; apiUrl?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<IntegrityResult> {
  const base = (input.apiUrl ?? DEFAULT_API_URL).replace(/\/+$/, '');
  const response = await fetchImpl(`${base}/v1/playback/integrity`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${input.sessionToken}`,
    },
    body: JSON.stringify({
      platform: input.platform,
      token: input.token,
      appId: input.appId ?? '',
    }),
  });
  const body = (await response.json().catch(() => null)) as
    (IntegrityResult & { code?: string }) | null;
  if (!response.ok || !body) {
    return {
      verdict: 'error',
      provider: null,
      message: body?.message ?? `HTTP ${response.status}`,
    };
  }
  return { verdict: body.verdict, provider: body.provider ?? null, message: body.message };
}

export type IntegrityStatus = 'idle' | 'requesting' | 'sent' | 'done' | 'error';

export interface IntegrityState {
  status: IntegrityStatus;
  verdict: string | null;
  provider: string | null;
  error: string | null;
}

export const INITIAL_INTEGRITY: IntegrityState = {
  status: 'idle',
  verdict: null,
  provider: null,
  error: null,
};

/**
 * Ask the app for a verdict and hand it to `send` (the player's `reportIntegrity`). Reports each
 * step through `update`. Shared by the React hook and usable without React.
 */
export async function requestVerdict(
  getVerdict: VerdictProvider,
  send: (verdict: IntegrityVerdict) => void,
  update: (state: IntegrityState) => void,
): Promise<void> {
  update({ ...INITIAL_INTEGRITY, status: 'requesting' });
  try {
    const verdict = await getVerdict();
    if (!verdict?.token) throw new Error('The verdict provider returned no token.');
    send(verdict);
    update({ ...INITIAL_INTEGRITY, status: 'sent' });
  } catch (error) {
    update({
      ...INITIAL_INTEGRITY,
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Mobile SDKs hand the player an app integrity verdict token (Play Integrity, App Attest) over the
 * postMessage bridge; the player sends it with its own session token, which never leaves the
 * player. The server records it (unverified until verification is set up) and answers a verdict.
 */
import type { IntegrityPlatform } from '@vaultstream/player-sdk';

import { API_URL } from './api';

const PLATFORMS: IntegrityPlatform[] = ['android', 'ios'];
const MAX_TOKEN = 16384;

export interface IntegrityAnswer {
  verdict: string;
  provider: string | null;
}

export async function reportIntegrity(
  sessionToken: string,
  input: { platform: unknown; token: unknown; appId?: unknown },
  fetchImpl: typeof fetch = fetch,
): Promise<IntegrityAnswer> {
  const { platform, token, appId } = input;
  if (
    !PLATFORMS.includes(platform as IntegrityPlatform) ||
    typeof token !== 'string' ||
    !token ||
    token.length > MAX_TOKEN
  ) {
    return { verdict: 'error', provider: null };
  }
  try {
    const response = await fetchImpl(`${API_URL}/v1/playback/integrity`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        platform,
        token,
        appId: typeof appId === 'string' ? appId.slice(0, 255) : '',
      }),
    });
    const body = (await response.json().catch(() => null)) as Partial<IntegrityAnswer> | null;
    if (!response.ok || !body?.verdict) return { verdict: 'error', provider: null };
    return { verdict: String(body.verdict), provider: body.provider ?? null };
  } catch {
    return { verdict: 'error', provider: null };
  }
}

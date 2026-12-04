import { type RefObject, useCallback, useRef, useState } from 'react';

import {
  INITIAL_INTEGRITY,
  type IntegrityState,
  requestVerdict,
  type VerdictProvider,
} from './integrity';
import type { VaultstreamPlayerHandle } from './VaultstreamPlayer';

/**
 * Sends an app integrity verdict once per player load:
 *
 *   const ref = useRef<VaultstreamPlayerHandle>(null);
 *   const integrity = useAppIntegrity(ref, getPlayIntegrityToken);
 *   <VaultstreamPlayer ref={ref} onReady={integrity.onReady} onIntegrity={integrity.onIntegrity} />
 *
 * `getVerdict` comes from your app's native module (Play Integrity, App Attest).
 */
export function useAppIntegrity(
  player: RefObject<VaultstreamPlayerHandle | null>,
  getVerdict: VerdictProvider | null,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [state, setState] = useState<IntegrityState>(INITIAL_INTEGRITY);
  const sent = useRef(false);

  const onReady = useCallback(() => {
    if (!enabled || !getVerdict || sent.current || !player.current) return;
    sent.current = true;
    void requestVerdict(
      getVerdict,
      (verdict) => player.current?.reportIntegrity(verdict),
      setState,
    );
  }, [enabled, getVerdict, player]);

  const onIntegrity = useCallback((data: { verdict: string; provider: string | null }) => {
    setState({
      status: data.verdict === 'error' ? 'error' : 'done',
      verdict: data.verdict,
      provider: data.provider,
      error: data.verdict === 'error' ? 'The verdict could not be sent.' : null,
    });
  }, []);

  return { ...state, onReady, onIntegrity };
}

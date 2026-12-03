/**
 * The real player in an iframe. In demo mode (no video) it renders the controls and the watermark
 * over a sample backdrop, and follows the theme and watermark passed here as they change.
 */
import {
  readEnvelope,
  wrap,
  type PlayerCommand,
  type PlayerEvent,
  type PlayerTheme,
  type WatermarkLayer,
} from '@vaultstream/player-sdk';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { demoPlayerUrl, PLAYER_ORIGIN } from '../lib/links';

export function PlayerPreview({
  theme,
  watermark,
  src,
  title = 'Player preview',
  className = '',
}: {
  theme?: Partial<PlayerTheme>;
  watermark?: WatermarkLayer[];
  /** A real player URL (from a preview OTP). Without it the player runs in demo mode. */
  src?: string;
  title?: string;
  className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const url = useMemo(() => src ?? demoPlayerUrl(), [src]);
  const command = useMemo<PlayerCommand>(
    () => ({ type: 'preview', theme, watermark }),
    [theme, watermark],
  );

  const send = useCallback(() => {
    if (src) return; // a real session ignores preview commands anyway
    try {
      frame.current?.contentWindow?.postMessage(wrap(command), PLAYER_ORIGIN);
    } catch {
      // The frame has not loaded the player yet; the ready event will send it again.
    }
  }, [command, src]);

  // Debounced, so typing in a color field doesn't flood the frame.
  useEffect(() => {
    const timer = window.setTimeout(send, 150);
    return () => window.clearTimeout(timer);
  }, [send]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readEnvelope<PlayerEvent>(event, {
        origin: PLAYER_ORIGIN,
        window: frame.current?.contentWindow ?? null,
      });
      if (message?.type === 'ready') send();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [send]);

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-black ${className}`}
    >
      <iframe
        ref={frame}
        src={url}
        title={title}
        onLoad={send}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
        className="absolute inset-0 h-full w-full border-0"
      />
    </div>
  );
}

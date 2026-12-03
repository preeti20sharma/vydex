import { parsePlayerParams } from './params';

/**
 * Phase 1 shell. Phase 5 adds the playback session call, Shaka Player, custom controls, the canvas
 * watermark, captions and chapters.
 */
export function App({ search = window.location.search }: { search?: string }) {
  const parsed = parsePlayerParams(search);

  if (!parsed.ok) {
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-2 bg-ink p-6 text-center text-white"
      >
        <p className="font-heading text-lg font-bold">Video unavailable</p>
        <p className="max-w-sm text-sm text-white/70">{parsed.error}</p>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full items-center justify-center bg-black text-white"
      style={
        parsed.params.primaryColor
          ? ({ '--primary': parsed.params.primaryColor } as React.CSSProperties)
          : undefined
      }
    >
      <span className="rounded-full bg-white/10 px-3 py-1 text-xs">Player loading…</span>
    </div>
  );
}

/** Where the watermark goes, and whether it is still on screen. */
import type { WatermarkLayer } from './session';

const DEFAULT_INTERVAL = 5000;

/** Deterministic 0-1 value per layer and step, so a resize does not make the text jump. */
function scatter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** Where a layer is at `now` (0-1 of the free space), or null while it is hidden. */
export function placeLayer(
  layer: WatermarkLayer,
  index: number,
  now: number,
): { x: number; y: number } | null {
  if (layer.type === 'static') return { x: layer.x ?? 0.05, y: layer.y ?? 0.05 };
  const interval = layer.interval ?? DEFAULT_INTERVAL;
  const cycle = interval + (layer.skip ?? 0);
  if (now % cycle >= interval) return null;
  const seed = Math.floor(now / cycle) * 7 + index * 101 + 1;
  return { x: scatter(seed), y: scatter(seed + 0.5) };
}

export function isTampered(canvas: HTMLCanvasElement): boolean {
  if (!canvas.isConnected) return true;
  const style = getComputedStyle(canvas);
  return (
    style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) < 0.9
  );
}

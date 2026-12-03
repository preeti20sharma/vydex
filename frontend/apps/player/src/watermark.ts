/**
 * The viewer watermark: text drawn on a canvas inside a closed shadow root over the video.
 *
 * Moving layers jump to a new random spot every `interval` ms (hidden for `skip` ms between
 * spots), so the text can't be cropped or blurred out of a recording at one fixed place.
 * If the overlay is removed, hidden or restyled (devtools, an extension), it is rebuilt at once;
 * `onTamper` lets the player pause when that keeps happening.
 */
import type { WatermarkLayer } from '@vaultstream/player-sdk';

export interface DrawCommand {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  opacity: number;
}

const BASE_HEIGHT = 720;
const PADDING = 0.03;

/** Deterministic 0..1 random from a seed, so a spot is stable for its whole interval. */
function random(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Where each layer goes at `elapsed` ms, in a `width` x `height` box (CSS pixels).
 * `measure` gives a text's width at a font size.
 */
export function layout(
  layers: WatermarkLayer[],
  width: number,
  height: number,
  elapsed: number,
  seed: number,
  measure: (text: string, size: number) => number,
): DrawCommand[] {
  if (width <= 0 || height <= 0) return [];
  const scale = height / BASE_HEIGHT;
  const out: DrawCommand[] = [];
  layers.forEach((layer, index) => {
    const size = Math.max(8, layer.size * scale);
    const textWidth = Math.min(measure(layer.text, size), width);
    const padX = width * PADDING;
    const padY = height * PADDING;
    const maxX = Math.max(padX, width - textWidth - padX);
    const maxY = Math.max(padY + size, height - padY);
    if (layer.type === 'static') {
      out.push({
        text: layer.text,
        x: Math.min(Math.max(layer.x * width, padX), maxX),
        y: Math.min(Math.max(layer.y * height + size, padY + size), maxY),
        size,
        color: layer.color,
        opacity: layer.opacity,
      });
      return;
    }
    const cycle = Math.max(1, layer.interval + layer.skip);
    const step = Math.floor(elapsed / cycle);
    if (elapsed - step * cycle >= layer.interval) return; // hidden between positions
    const r1 = random(seed + index * 7919 + step * 104729);
    const r2 = random(seed + index * 15485863 + step * 32452843);
    out.push({
      text: layer.text,
      x: padX + r1 * (maxX - padX),
      y: padY + size + r2 * (maxY - padY - size),
      size,
      color: layer.color,
      opacity: layer.opacity,
    });
  });
  return out;
}

const HOST_STYLE =
  'position:absolute!important;inset:0!important;pointer-events:none!important;' +
  'z-index:30!important;display:block!important;visibility:visible!important;' +
  'opacity:1!important;transform:none!important;filter:none!important;clip-path:none!important;';

export class Watermark {
  private host!: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private layers: WatermarkLayer[];
  private readonly started = performance.now();
  private readonly seed = Math.floor(Math.random() * 1e9);
  private timer: ReturnType<typeof setInterval> | null = null;
  private resize: ResizeObserver | null = null;
  private watcher: MutationObserver | null = null;
  private hostWatcher: MutationObserver | null = null;
  private signature = '';
  private tampering: number[] = [];
  private destroyed = false;

  constructor(
    private readonly container: HTMLElement,
    layers: WatermarkLayer[],
    private readonly onTamper?: () => void,
  ) {
    this.layers = layers;
    this.build();
    this.timer = setInterval(() => this.tick(), 200);
    this.watcher = new MutationObserver(() => this.check());
    this.watcher.observe(container, { childList: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.draw(true));
      this.resize.observe(container);
    }
  }

  update(layers: WatermarkLayer[]): void {
    this.layers = layers;
    this.draw(true);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer) clearInterval(this.timer);
    this.watcher?.disconnect();
    this.hostWatcher?.disconnect();
    this.resize?.disconnect();
    this.host.remove();
  }

  private build(): void {
    this.host?.remove();
    this.host = document.createElement('div');
    this.host.setAttribute('style', HOST_STYLE);
    this.host.setAttribute('aria-hidden', 'true');
    const root = this.host.attachShadow({ mode: 'closed' });
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('style', 'width:100%;height:100%;display:block;');
    root.appendChild(this.canvas);
    this.container.appendChild(this.host);
    this.hostWatcher?.disconnect();
    this.hostWatcher = new MutationObserver(() => this.check());
    this.hostWatcher.observe(this.host, { attributes: true });
    this.signature = '';
    this.draw(true);
  }

  private check(): void {
    if (this.destroyed) return;
    const style = this.host.isConnected ? getComputedStyle(this.host) : null;
    const intact =
      this.host.parentElement === this.container &&
      this.host.getAttribute('style') === HOST_STYLE &&
      this.canvas.isConnected &&
      (!style ||
        (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'));
    if (intact) return;
    this.build();
    const now = Date.now();
    this.tampering = [...this.tampering.filter((t) => now - t < 10_000), now];
    if (this.tampering.length >= 3) this.onTamper?.();
  }

  private tick(): void {
    this.check();
    this.draw(false);
  }

  private draw(force: boolean): void {
    if (this.destroyed) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const ctx = this.canvas.getContext('2d');
    if (!ctx || !width || !height) return;
    const font = (size: number) => `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const commands = layout(
      this.layers,
      width,
      height,
      performance.now() - this.started,
      this.seed,
      (text, size) => {
        ctx.font = font(size);
        return ctx.measureText(text).width;
      },
    );
    const signature = `${width}x${height}|${JSON.stringify(commands)}`;
    if (!force && signature === this.signature) return;
    this.signature = signature;
    const ratio = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(width * ratio))
      this.canvas.width = Math.round(width * ratio);
    if (this.canvas.height !== Math.round(height * ratio))
      this.canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const c of commands) {
      ctx.font = font(c.size);
      ctx.globalAlpha = c.opacity;
      ctx.fillStyle = c.color;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 2;
      ctx.fillText(c.text, c.x, c.y);
    }
    ctx.globalAlpha = 1;
  }
}

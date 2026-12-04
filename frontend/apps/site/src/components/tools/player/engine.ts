/** The small surface the player test UI needs from hls.js or dash.js. */

export interface Rendition {
  /** Index to pass to `setRendition`. */
  index: number;
  width: number;
  height: number;
  /** Bits per second. */
  bitrate: number;
  codecs: string | null;
}

export interface EngineStats {
  /** null until the manifest says. */
  live: boolean | null;
  /** Current video rendition. */
  rendition: Rendition | null;
  /** Typical segment duration in seconds. */
  segmentSeconds: number | null;
  /** The player's bandwidth estimate in bits per second. */
  bandwidth: number | null;
  /** True while the player picks renditions itself. */
  auto: boolean;
}

export type EventLevel = 'info' | 'warn' | 'error';

export interface EngineEvent {
  level: EventLevel;
  name: string;
  detail?: string;
}

export interface Engine {
  /** Library name and version, e.g. "hls.js 1.7.4". */
  label: string;
  stats(): EngineStats;
  renditions(): Rendition[];
  /** A rendition index, or "auto" for adaptive switching. */
  setRendition(index: number | 'auto'): void;
  destroy(): void;
}

export interface EngineCallbacks {
  /** A player event for the log. */
  onEvent: (event: EngineEvent) => void;
  /** Renditions or stream details changed; refresh what is shown. */
  onChange: () => void;
}

/**
 * Attaches a player to the video element and resolves once the manifest is parsed. Rejects with a
 * readable message when the stream cannot be loaded.
 */
export type CreateEngine = (
  video: HTMLVideoElement,
  url: string,
  callbacks: EngineCallbacks,
) => Promise<Engine>;

export const renditionLabel = (r: Pick<Rendition, 'width' | 'height'>) =>
  r.height ? `${r.width}×${r.height}` : 'Audio only';

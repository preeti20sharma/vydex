/**
 * Playback heartbeats: `POST /v1/playback/heartbeat` on start, every `interval` seconds while
 * playing (the server sets it, 10 by default), and on pause, seek, end and error. When the page is
 * hidden or closed the pending watch time goes out with `navigator.sendBeacon` (JSON as text/plain).
 *
 * The answer can stop playback (`stop: {code: "blocked", message}`), after which nothing more is
 * sent. A 401 means the session is gone, so sending stops too; a 429 waits for `Retry-After`.
 */
import { API_URL } from './api';

export type HeartbeatEvent = 'start' | 'heartbeat' | 'pause' | 'seek' | 'ended' | 'error';

export interface HeartbeatSnapshot {
  position: number;
  rendition: { height: number; bitrate: number };
  bufferSeconds: number;
  droppedFrames: number;
}

export interface ClientSignals {
  webdriver: boolean;
  headless: boolean;
  devtools: boolean;
  encryptedMedia: boolean | null;
  visibility: 'visible' | 'hidden';
}

export interface HeartbeatStop {
  code: string;
  message: string;
}

export interface HeartbeatOptions {
  sessionToken: string;
  /** What is playing now: position, rendition and playback health. */
  snapshot: () => HeartbeatSnapshot;
  /** The server stopped playback (the viewer was blocked). Called once. */
  onStop: (stop: HeartbeatStop) => void;
  /** Resolves to whether encrypted media (EME) is available; reported once known. */
  encryptedMedia?: () => Promise<boolean>;
  /** A live stream: heartbeats say so (informational; the session already knows). */
  isLive?: boolean;
  url?: string;
  fetch?: typeof fetch;
  sendBeacon?: (url: string, data: Blob) => boolean;
  now?: () => number;
  /** Where visibilitychange (document) and pagehide (window) are listened for. */
  doc?: Document;
  win?: Window;
}

export const DEFAULT_INTERVAL = 10;
const DEFAULT_RETRY_AFTER = 30;
/** A sample further apart than this (a stall, a frozen tab) counts for nothing. */
const MAX_SAMPLE_GAP_MS = 3000;
/** Faster than this per wall-clock second is a seek, not playback. */
const MAX_RATE = 4;

/** Cheap, side-effect-free signals the piracy rules look at. */
export function clientSignals(
  encryptedMedia: boolean | null,
  win: Window = window,
  doc: Document = document,
): ClientSignals {
  const nav = win.navigator;
  // Inside an iframe the outer window is the embedding page, so the size gap means nothing there.
  let framed = true;
  try {
    framed = win.self !== win.top;
  } catch {
    framed = true;
  }
  const gap = Math.max(win.outerWidth - win.innerWidth, win.outerHeight - win.innerHeight);
  return {
    webdriver: nav.webdriver === true,
    headless: /headless/i.test(nav.userAgent),
    devtools: !framed && win.outerWidth > 0 && gap > 160,
    encryptedMedia,
    visibility: doc.visibilityState === 'hidden' ? 'hidden' : 'visible',
  };
}

export class Heartbeat {
  private readonly opts: HeartbeatOptions;
  private readonly url: string;
  private readonly now: () => number;
  private interval = DEFAULT_INTERVAL;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private playing = false;
  private dead = false;
  private retryAt = 0;
  private watched = 0;
  private lastSample: { position: number; at: number } | null = null;
  private eme: boolean | null = null;
  private emeProbe: Promise<unknown> | null = null;

  constructor(opts: HeartbeatOptions) {
    this.opts = opts;
    this.url = opts.url ?? `${API_URL}/v1/playback/heartbeat`;
    this.now = opts.now ?? (() => Date.now());
    this.emeProbe =
      opts
        .encryptedMedia?.()
        .then((available) => {
          this.eme = available;
        })
        .catch(() => {
          this.eme = false;
        }) ?? null;
    (opts.doc ?? document).addEventListener('visibilitychange', this.onVisibility);
    (opts.win ?? window).addEventListener('pagehide', this.onPageHide);
  }

  /** Seconds of watch time waiting to be reported. */
  get pendingSeconds(): number {
    return this.watched;
  }

  get stopped(): boolean {
    return this.dead;
  }

  // ---------------------------------------------------------------- media events

  /** Playback is running (the media's `playing` event). The first one sends `start`. */
  playingNow(): void {
    if (this.dead) return;
    this.playing = true;
    this.lastSample = null;
    if (!this.started) {
      this.started = true;
      void this.send('start');
    } else this.schedule();
  }

  paused(): void {
    if (this.dead) return;
    this.playing = false;
    this.lastSample = null;
    this.clearTimer();
    if (this.started) void this.send('pause');
  }

  /** The viewer started seeking: the jump is not watch time. */
  seeking(): void {
    this.lastSample = null;
  }

  seeked(): void {
    this.lastSample = null;
    if (this.started && !this.dead) void this.send('seek');
  }

  ended(): void {
    if (this.dead) return;
    this.playing = false;
    this.lastSample = null;
    this.clearTimer();
    if (this.started) void this.send('ended');
  }

  error(code: string, message: string): void {
    if (this.dead) return;
    this.playing = false;
    this.clearTimer();
    void this.send('error', { code, message: message.slice(0, 500) });
  }

  /**
   * A position sample while playing (timeupdate). Watch time is the smaller of the position change
   * and the wall-clock time since the previous sample, so slow motion, fast playback and seeks are
   * never counted as more than was actually played.
   */
  sample(position: number): void {
    if (!this.playing || this.dead) return;
    const at = this.now();
    const last = this.lastSample;
    this.lastSample = { position, at };
    if (!last) return;
    const elapsed = at - last.at;
    const moved = position - last.position;
    if (elapsed <= 0 || elapsed > MAX_SAMPLE_GAP_MS || moved <= 0) return;
    if (moved > (elapsed / 1000) * MAX_RATE + 0.5) return; // a jump, not playback
    this.watched += Math.min(moved, elapsed / 1000);
  }

  destroy(): void {
    this.dead = true;
    this.clearTimer();
    (this.opts.doc ?? document).removeEventListener('visibilitychange', this.onVisibility);
    (this.opts.win ?? window).removeEventListener('pagehide', this.onPageHide);
  }

  // ---------------------------------------------------------------- sending

  private readonly onVisibility = () => {
    if ((this.opts.doc ?? document).visibilityState === 'hidden') this.beacon();
  };

  private readonly onPageHide = () => this.beacon();

  /** The page is going away: report what is pending without waiting for an answer. */
  beacon(): void {
    if (this.dead || !this.started) return;
    const body = JSON.stringify(this.body('heartbeat'));
    this.watched = 0;
    const blob = new Blob([body], { type: 'text/plain' });
    const sendBeacon =
      this.opts.sendBeacon ??
      (typeof navigator !== 'undefined' && navigator.sendBeacon
        ? (url: string, data: Blob) => navigator.sendBeacon(url, data)
        : null);
    if (sendBeacon?.(this.url, blob)) return;
    void (this.opts.fetch ?? fetch)(this.url, {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { 'Content-Type': 'text/plain' },
      body,
    }).catch(() => undefined);
  }

  private body(event: HeartbeatEvent, error?: HeartbeatStop) {
    const snap = this.opts.snapshot();
    return {
      sessionToken: this.opts.sessionToken,
      event,
      position: Math.max(0, Number.isFinite(snap.position) ? snap.position : 0),
      watchedSeconds: Math.round(this.watched * 1000) / 1000,
      rendition: {
        height: Math.max(0, Math.round(snap.rendition.height || 0)),
        bitrate: Math.max(0, Math.round(snap.rendition.bitrate || 0)),
      },
      bufferSeconds: Math.max(0, Math.round((snap.bufferSeconds || 0) * 10) / 10),
      droppedFrames: Math.max(0, Math.round(snap.droppedFrames || 0)),
      ...(error ? { error } : {}),
      ...(this.opts.isLive ? { isLive: true } : {}),
      signals: clientSignals(this.eme, this.opts.win ?? window, this.opts.doc ?? document),
    };
  }

  private async send(event: HeartbeatEvent, error?: HeartbeatStop): Promise<void> {
    if (this.dead) return;
    if (this.now() < this.retryAt) {
      // Rate limited: keep the watch time for the next heartbeat after the wait.
      if (this.playing) this.schedule((this.retryAt - this.now()) / 1000);
      return;
    }
    this.clearTimer();
    if (this.eme === null && this.emeProbe) {
      // The first heartbeat can wait a moment for the encrypted-media check.
      await Promise.race([this.emeProbe, new Promise((r) => setTimeout(r, 1000))]);
      this.emeProbe = null;
      if (this.dead) return;
    }
    const body = this.body(event, error);
    this.watched = 0;
    let response: Response;
    try {
      response = await (this.opts.fetch ?? fetch)(this.url, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      this.schedule(); // offline for a moment: try again on the usual beat
      return;
    }
    if (this.dead) return;
    if (response.status === 401) {
      this.destroy();
      return;
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('Retry-After'));
      const wait = Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RETRY_AFTER;
      this.retryAt = this.now() + wait * 1000;
      this.watched += body.watchedSeconds; // not counted by the server; send it later
      this.schedule(wait);
      return;
    }
    if (!response.ok) {
      this.schedule();
      return;
    }
    const answer = (await response.json().catch(() => null)) as {
      interval?: unknown;
      stop?: unknown;
    } | null;
    if (this.dead) return;
    if (typeof answer?.interval === 'number' && answer.interval > 0)
      this.interval = Math.min(300, Math.max(1, answer.interval));
    const stop = answer?.stop as Partial<HeartbeatStop> | null | undefined;
    if (stop && typeof stop === 'object' && typeof stop.code === 'string') {
      this.destroy();
      this.opts.onStop({
        code: stop.code,
        message:
          typeof stop.message === 'string' && stop.message ? stop.message : 'Playback was stopped.',
      });
      return;
    }
    this.schedule();
  }

  private schedule(seconds = this.interval): void {
    this.clearTimer();
    if (this.dead || !this.playing) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.send('heartbeat');
    }, seconds * 1000);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

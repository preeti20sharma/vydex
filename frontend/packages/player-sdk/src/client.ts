/**
 * Control an embedded player from the page around it:
 *
 *   const player = Vaultstream.getInstance(document.querySelector('iframe'));
 *   player.on('ready', () => player.play());
 *   player.on('timeupdate', ({ currentTime }) => console.log(currentTime));
 *
 * Messages go only to the iframe's own origin, and events are accepted only from that origin and
 * that iframe's window.
 */
import {
  type PlayerCommand,
  type PlayerEvent,
  type PlayerState,
  readEnvelope,
  wrap,
} from './protocol';

export type PlayerEventName = Exclude<PlayerEvent['type'], 'state' | 'loading'>;
export type PlayerEventData<N extends PlayerEventName> = Omit<
  Extract<PlayerEvent, { type: N }>,
  'type'
>;
type Listener<N extends PlayerEventName> = (data: PlayerEventData<N>) => void;

const STATE_TIMEOUT_MS = 3000;
const instances = new WeakMap<HTMLIFrameElement, PlayerClient>();

let sequence = 0;
const nextId = () => `r${Date.now().toString(36)}${(sequence++).toString(36)}`;

export class PlayerClient {
  readonly iframe: HTMLIFrameElement;
  private listeners = new Map<PlayerEventName, Set<Listener<PlayerEventName>>>();
  private pending = new Map<string, (state: PlayerState) => void>();
  private queue: PlayerCommand[] = [];
  private last: Partial<PlayerState> = {};
  private isReady = false;
  private failed = false;
  private destroyed = false;
  private readonly onMessage = (event: MessageEvent) => this.receive(event);
  private readonly hello = () => this.post({ type: 'hello' }, true);

  constructor(iframe: HTMLIFrameElement) {
    if (!iframe || iframe.tagName !== 'IFRAME') {
      throw new TypeError('getInstance() needs the player <iframe> element.');
    }
    this.iframe = iframe;
    window.addEventListener('message', this.onMessage);
    // The player may have loaded before this script did: ask it to say where it is.
    iframe.addEventListener('load', this.hello);
    this.hello();
  }

  /** The player's origin, read each time because a page may set `src` later or change it. */
  get origin(): string {
    return new URL(this.iframe.src, window.location.href).origin;
  }

  /** True once the video has loaded and can play. */
  get ready(): boolean {
    return this.isReady;
  }

  play(): void {
    this.post({ type: 'play' });
  }

  pause(): void {
    this.post({ type: 'pause' });
  }

  seek(seconds: number): void {
    if (Number.isFinite(seconds)) this.post({ type: 'seek', time: Math.max(0, seconds) });
  }

  setSpeed(rate: number): void {
    if (Number.isFinite(rate) && rate > 0) this.post({ type: 'setSpeed', rate });
  }

  /** A height such as 720, or 'auto' for adaptive quality. */
  setQuality(height: number | 'auto'): void {
    this.post({ type: 'setQuality', height });
  }

  async getCurrentTime(): Promise<number> {
    return (await this.state()).currentTime;
  }

  async getDuration(): Promise<number> {
    return (await this.state()).duration;
  }

  /** The player's full state, asked fresh from the iframe. */
  state(): Promise<PlayerState> {
    const requestId = nextId();
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        resolve(this.snapshot());
      }, STATE_TIMEOUT_MS);
      this.pending.set(requestId, (state) => {
        window.clearTimeout(timer);
        resolve(state);
      });
      this.post({ type: 'getState', requestId }, true);
    });
  }

  on<N extends PlayerEventName>(name: N, listener: Listener<N>): () => void {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(listener as Listener<PlayerEventName>);
    return () => this.off(name, listener);
  }

  off<N extends PlayerEventName>(name: N, listener: Listener<N>): void {
    this.listeners.get(name)?.delete(listener as Listener<PlayerEventName>);
  }

  /** Stop listening. The iframe itself is left alone. */
  destroy(): void {
    this.destroyed = true;
    window.removeEventListener('message', this.onMessage);
    this.iframe.removeEventListener('load', this.hello);
    this.listeners.clear();
    this.queue = [];
    instances.delete(this.iframe);
  }

  private snapshot(): PlayerState {
    return {
      currentTime: this.last.currentTime ?? 0,
      duration: this.last.duration ?? 0,
      paused: this.last.paused ?? true,
      ended: this.last.ended ?? false,
      playbackRate: this.last.playbackRate ?? 1,
      quality: this.last.quality ?? 0,
      qualities: this.last.qualities ?? [],
      ready: this.isReady,
    };
  }

  private post(command: PlayerCommand, always = false): void {
    if (this.destroyed) return;
    if (!always && !this.isReady) {
      this.queue.push(command);
      return;
    }
    // Before the iframe opens there is nobody to tell, and browsers log an error for trying.
    if (this.iframe.contentDocument?.URL === 'about:blank') return;
    this.iframe.contentWindow?.postMessage(wrap(command), this.origin);
  }

  private receive(event: MessageEvent): void {
    const message = readEnvelope<PlayerEvent>(event, {
      origin: this.origin,
      window: this.iframe.contentWindow,
    });
    if (!message) return;
    switch (message.type) {
      case 'loading':
        // Also after a reload or a new `src`: hold commands until the new video is ready.
        this.isReady = false;
        this.failed = false;
        this.last = {};
        return;
      case 'error':
        // Said again in answer to each hello.
        if (this.failed) return;
        this.failed = true;
        this.isReady = false;
        break;
      case 'state': {
        const { requestId, type: _type, ...state } = message;
        this.last = state;
        if (state.ready && !this.isReady) this.becomeReady(state.duration, state.qualities);
        this.pending.get(requestId)?.(state);
        this.pending.delete(requestId);
        return;
      }
      case 'ready':
        if (this.isReady) return;
        this.becomeReady(message.duration, message.qualities);
        return;
      case 'timeupdate':
        this.last.currentTime = message.currentTime;
        this.last.duration = message.duration;
        break;
      case 'play':
        this.last.paused = false;
        this.last.ended = false;
        break;
      case 'pause':
        this.last.paused = true;
        break;
      case 'ended':
        this.last.ended = true;
        this.last.paused = true;
        break;
      case 'qualitychange':
        this.last.quality = message.height;
        break;
    }
    this.emit(message.type, message);
  }

  private becomeReady(duration: number, qualities: number[]): void {
    this.isReady = true;
    this.last.duration = duration;
    this.last.qualities = qualities;
    const queued = this.queue;
    this.queue = [];
    queued.forEach((command) => this.post(command));
    this.emit('ready', { type: 'ready', duration, qualities });
  }

  private emit(name: PlayerEventName, message: PlayerEvent): void {
    const { type: _type, ...data } = message as PlayerEvent & Record<string, unknown>;
    [...(this.listeners.get(name) ?? [])].forEach((listener) => {
      try {
        listener(data as PlayerEventData<PlayerEventName>);
      } catch (error) {
        console.error(error);
      }
    });
  }
}

/** One controller per iframe: calling it twice returns the same object. */
export function getInstance(iframe: HTMLIFrameElement): PlayerClient {
  let instance = instances.get(iframe);
  if (!instance) {
    instance = new PlayerClient(iframe);
    instances.set(iframe, instance);
  }
  return instance;
}

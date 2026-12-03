/**
 * What the controls drive. An HTMLVideoElement fits as is; DemoMedia stands in for it in the
 * dashboard preview, where there is no video to play.
 */
export interface MediaLike extends EventTarget {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  readonly buffered: TimeRanges;
  play(): Promise<void>;
  pause(): void;
}

class Ranges implements TimeRanges {
  constructor(private readonly ends: () => number) {}
  get length() {
    return 1;
  }
  start(): number {
    return 0;
  }
  end(): number {
    return this.ends();
  }
}

export class DemoMedia extends EventTarget implements MediaLike {
  readonly duration: number;
  paused = true;
  ended = false;
  private time = 0;
  private vol = 1;
  private mute = false;
  private rate = 1;
  private timer: ReturnType<typeof setInterval> | null = null;
  readonly buffered: TimeRanges = new Ranges(() => Math.min(this.duration, this.time + 40));

  constructor(duration = 150) {
    super();
    this.duration = duration;
  }

  get currentTime() {
    return this.time;
  }

  set currentTime(value: number) {
    this.time = Math.min(Math.max(0, value), this.duration);
    this.ended = false;
    this.fire('seeked');
    this.fire('timeupdate');
  }

  get volume() {
    return this.vol;
  }

  set volume(value: number) {
    this.vol = Math.min(Math.max(0, value), 1);
    this.fire('volumechange');
  }

  get muted() {
    return this.mute;
  }

  set muted(value: boolean) {
    this.mute = value;
    this.fire('volumechange');
  }

  get playbackRate() {
    return this.rate;
  }

  set playbackRate(value: number) {
    this.rate = value;
    this.fire('ratechange');
  }

  play(): Promise<void> {
    if (this.ended) this.time = 0;
    this.paused = false;
    this.ended = false;
    this.fire('play');
    this.fire('playing');
    this.timer ??= setInterval(() => this.tick(0.25), 250);
    return Promise.resolve();
  }

  pause(): void {
    this.stop();
    if (!this.paused) {
      this.paused = true;
      this.fire('pause');
    }
  }

  destroy(): void {
    this.stop();
  }

  private tick(seconds: number) {
    this.time = Math.min(this.duration, this.time + seconds * this.rate);
    this.fire('timeupdate');
    if (this.time >= this.duration) {
      this.stop();
      this.paused = true;
      this.ended = true;
      this.fire('pause');
      this.fire('ended');
    }
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private fire(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

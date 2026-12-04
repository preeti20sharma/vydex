/**
 * The typed surface of a future native player (ExoPlayer/Media3 on Android, AVPlayer on iOS) with
 * hardware DRM. It mirrors the WebView player's handle and events so apps can switch without
 * changing their code. `createNativePlayer` rejects with `NotImplementedError` in this preview.
 */
import type { IntegrityPlatform, PlayerState } from '@vaultstream/player-sdk';

import { NotImplementedError } from './errors';

export type { PlayerState };

export interface NativePlayerOptions {
  otp: string;
  playbackInfo: string;
  /** Player profile id: the same profile as the web player (colors, controls, captions). */
  player?: string | number;
  apiUrl?: string;
  startTime?: number;
  autoplay?: boolean;
  /** Prefer a downloaded copy when one exists (see `download()`). */
  offlineId?: string;
}

export interface NativePlayerEvents {
  ready: { duration: number; qualities: number[] };
  play: Record<string, never>;
  pause: Record<string, never>;
  timeupdate: { currentTime: number; duration: number };
  ended: Record<string, never>;
  error: { code: string; message: string };
  qualitychange: { height: number };
  integrity: { verdict: string; provider: string | null };
}

export interface NativePlayer {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setSpeed(rate: number): void;
  setQuality(height: number | 'auto'): void;
  reportIntegrity(verdict: { platform: IntegrityPlatform; token: string; appId?: string }): void;
  getState(): Promise<PlayerState>;
  on<E extends keyof NativePlayerEvents>(
    event: E,
    listener: (data: NativePlayerEvents[E]) => void,
  ): () => void;
  release(): Promise<void>;
}

export const nativePlayerSupport = {
  available: false,
  reason:
    'The native player is on the roadmap. Use <VaultstreamPlayer>, which plays the web player in a WebView with the same profile and events.',
} as const;

export function createNativePlayer(options: NativePlayerOptions): Promise<NativePlayer> {
  void options;
  return Promise.reject(
    new NotImplementedError('createNativePlayer()', nativePlayerSupport.reason),
  );
}

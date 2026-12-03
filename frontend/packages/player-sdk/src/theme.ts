/**
 * Player profile options and watermark layers, as the playback session returns them.
 * Mirrors backend/apps/playback/theme.py (DEFAULT_THEME) and watermark.py: keep them in step.
 */

export type PlayButtonShape = 'circle' | 'rounded' | 'square';
export type CaptionSize = 'small' | 'medium' | 'large';
export type AutoResume = 'off' | 'ask' | 'auto';
export type LogoPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface EndScreen {
  enabled: boolean;
  text: string;
  buttonLabel: string;
  buttonUrl: string;
}

export interface PlayerTheme {
  primaryColor: string;
  playButtonShape: PlayButtonShape;
  skipButtons: boolean;
  skipSeconds: number;
  speedControl: boolean;
  speeds: number[];
  captionsControl: boolean;
  captionSearch: boolean;
  captionColor: string;
  captionBackground: string;
  captionBackgroundOpacity: number;
  captionSize: CaptionSize;
  progressBar: boolean;
  timeText: boolean;
  durationPosition: 'left' | 'right';
  volumeControl: boolean;
  qualityControl: boolean;
  qualityLabels: Record<string, string>;
  fullscreen: boolean;
  airplay: boolean;
  pictureInPicture: boolean;
  settingsMenu: boolean;
  keyboardShortcuts: boolean;
  chapters: boolean;
  autoResume: AutoResume;
  replayAtEnd: boolean;
  lockControls: boolean;
  logoUrl: string;
  logoLink: string;
  logoPosition: LogoPosition;
  endScreen: EndScreen;
}

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

export const DEFAULT_THEME: PlayerTheme = {
  primaryColor: '#14B8A6',
  playButtonShape: 'circle',
  skipButtons: true,
  skipSeconds: 10,
  speedControl: true,
  speeds: [0.5, 0.75, 1, 1.25, 1.5, 2],
  captionsControl: true,
  captionSearch: false,
  captionColor: '#FFFFFF',
  captionBackground: '#000000',
  captionBackgroundOpacity: 0.75,
  captionSize: 'medium',
  progressBar: true,
  timeText: true,
  durationPosition: 'right',
  volumeControl: true,
  qualityControl: true,
  qualityLabels: {},
  fullscreen: true,
  airplay: true,
  pictureInPicture: true,
  settingsMenu: true,
  keyboardShortcuts: true,
  chapters: true,
  autoResume: 'ask',
  replayAtEnd: true,
  lockControls: false,
  logoUrl: '',
  logoLink: '',
  logoPosition: 'top-right',
  endScreen: { enabled: false, text: '', buttonLabel: '', buttonUrl: '' },
};

/** Defaults filled in, unknown keys dropped. The server already validated; this is defensive. */
export function mergeTheme(partial: Partial<PlayerTheme> | null | undefined): PlayerTheme {
  const out = { ...DEFAULT_THEME };
  if (!partial || typeof partial !== 'object') return out;
  for (const key of Object.keys(DEFAULT_THEME) as (keyof PlayerTheme)[]) {
    const value = partial[key];
    if (value !== undefined && typeof value === typeof DEFAULT_THEME[key]) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  out.endScreen = { ...DEFAULT_THEME.endScreen, ...(partial.endScreen ?? {}) };
  return out;
}

export interface WatermarkLayerBase {
  text: string;
  /** #RRGGBB */
  color: string;
  /** 0.05 to 1 */
  opacity: number;
  /** Font size in px at 720p; scaled with the player's height. */
  size: number;
}

export interface MovingWatermarkLayer extends WatermarkLayerBase {
  type: 'moving';
  /** Milliseconds at each position. */
  interval: number;
  /** Milliseconds hidden between positions. */
  skip: number;
}

export interface StaticWatermarkLayer extends WatermarkLayerBase {
  type: 'static';
  /** 0 to 1, from the left. */
  x: number;
  /** 0 to 1, from the top. */
  y: number;
}

export type WatermarkLayer = MovingWatermarkLayer | StaticWatermarkLayer;

export const WATERMARK_VARIABLES = ['name', 'email', 'userId', 'ip', 'date'] as const;
export const MAX_WATERMARK_LAYERS = 5;

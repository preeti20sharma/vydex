/** Messages between the caption generator and its speech-recognition worker. */
import type { TimedChunk } from '@/lib/tools/captions';

export type WorkerRequest = {
  type: 'transcribe';
  /** Mono PCM at 16 kHz. */
  audio: Float32Array;
  model: string;
  /** Whisper language name such as "english"; null to detect it. */
  language: string | null;
  /** Translate the speech to English instead of transcribing it. */
  translate: boolean;
};

export type WorkerResponse =
  | { type: 'loading'; device: 'webgpu' | 'wasm'; loaded: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'progress'; index: number; count: number }
  /** The detected spoken language (ISO 639-1 code), or null when detection failed. */
  | { type: 'language'; code: string | null }
  | {
      type: 'window';
      index: number;
      count: number;
      offset: number;
      windowEnd: number;
      chunks: TimedChunk[];
    }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface ModelChoice {
  value: 'fast' | 'balanced' | 'accurate';
  label: string;
  model: string;
  /** First-time download, roughly (it depends on whether WebGPU is used). */
  size: string;
}

export const MODELS: ModelChoice[] = [
  { value: 'fast', label: 'Fast', model: 'onnx-community/whisper-tiny', size: 'smallest download' },
  {
    value: 'balanced',
    label: 'Balanced',
    model: 'onnx-community/whisper-base',
    size: 'medium download',
  },
  {
    value: 'accurate',
    label: 'Accurate',
    model: 'onnx-community/whisper-small',
    size: 'largest download, a few hundred MB',
  },
];

/** Spoken languages offered in the picker, as Whisper names them, with their ISO 639-1 codes. */
export const LANGUAGES: { value: string; label: string; code: string }[] = [
  { value: 'english', label: 'English', code: 'en' },
  { value: 'spanish', label: 'Spanish', code: 'es' },
  { value: 'french', label: 'French', code: 'fr' },
  { value: 'german', label: 'German', code: 'de' },
  { value: 'italian', label: 'Italian', code: 'it' },
  { value: 'portuguese', label: 'Portuguese', code: 'pt' },
  { value: 'dutch', label: 'Dutch', code: 'nl' },
  { value: 'polish', label: 'Polish', code: 'pl' },
  { value: 'turkish', label: 'Turkish', code: 'tr' },
  { value: 'russian', label: 'Russian', code: 'ru' },
  { value: 'ukrainian', label: 'Ukrainian', code: 'uk' },
  { value: 'arabic', label: 'Arabic', code: 'ar' },
  { value: 'hindi', label: 'Hindi', code: 'hi' },
  { value: 'bengali', label: 'Bengali', code: 'bn' },
  { value: 'tamil', label: 'Tamil', code: 'ta' },
  { value: 'indonesian', label: 'Indonesian', code: 'id' },
  { value: 'vietnamese', label: 'Vietnamese', code: 'vi' },
  { value: 'thai', label: 'Thai', code: 'th' },
  { value: 'chinese', label: 'Chinese', code: 'zh' },
  { value: 'japanese', label: 'Japanese', code: 'ja' },
  { value: 'korean', label: 'Korean', code: 'ko' },
  { value: 'swedish', label: 'Swedish', code: 'sv' },
  { value: 'greek', label: 'Greek', code: 'el' },
  { value: 'hebrew', label: 'Hebrew', code: 'he' },
];

/** Readable name for a detected language code: a listed language, else the browser's name for it. */
export function languageName(code: string): string {
  const listed = LANGUAGES.find((l) => l.code === code);
  if (listed) return listed.label;
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

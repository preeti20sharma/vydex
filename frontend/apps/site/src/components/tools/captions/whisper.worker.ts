/**
 * Speech recognition in a Web Worker so the page stays responsive. Loads a Whisper model with
 * transformers.js (WebGPU when available, WebAssembly otherwise), then transcribes 30-second
 * windows one at a time and posts each window's timed text back as it finishes. When no language is
 * given, it is detected once from the first window, so every window uses the same language.
 */
import {
  env,
  pipeline,
  Tensor,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';

import type { WorkerRequest, WorkerResponse } from './protocol';

// Models come from the public Hugging Face hub and are cached by the browser after the first run.
env.allowLocalModels = false;

const SAMPLE_RATE = 16000;
const WINDOW_SECONDS = 30;

const post = (message: WorkerResponse) => self.postMessage(message);

type Device = 'webgpu' | 'wasm';

let loaded: { model: string; device: Device; asr: AutomaticSpeechRecognitionPipeline } | null =
  null;

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function load(model: string): Promise<AutomaticSpeechRecognitionPipeline> {
  if (loaded?.model === model) return loaded.asr;
  if (loaded) {
    await loaded.asr.dispose();
    loaded = null;
  }
  const devices: Device[] = (await hasWebGpu()) ? ['webgpu', 'wasm'] : ['wasm'];
  let lastError: unknown = null;
  for (const device of devices) {
    try {
      post({ type: 'loading', device, loaded: 0, total: 0 });
      const asr = await pipeline('automatic-speech-recognition', model, {
        device,
        dtype:
          device === 'webgpu'
            ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
            : { encoder_model: 'q8', decoder_model_merged: 'q8' },
        progress_callback: (info) => {
          if (info.status === 'progress_total')
            post({ type: 'loading', device, loaded: info.loaded, total: info.total });
        },
      });
      loaded = { model, device, asr };
      post({ type: 'ready', device });
      return asr;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Could not load the model');
}

/**
 * Whisper's own language identification: one decoder step after the start-of-transcript token,
 * keeping the most likely language token. (The pipeline would otherwise assume English.)
 */
async function detectLanguage(
  asr: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
): Promise<string | null> {
  const config = asr.model.generation_config as unknown as {
    lang_to_id?: Record<string, number>;
    decoder_start_token_id?: number;
  } | null;
  if (!config?.lang_to_id || config.decoder_start_token_id == null) return null;
  const { input_features } = (await asr.processor(audio)) as { input_features: Tensor };
  const decoderInput = new Tensor(
    'int64',
    BigInt64Array.from([BigInt(config.decoder_start_token_id)]),
    [1, 1],
  );
  const output = (await asr.model({ input_features, decoder_input_ids: decoderInput })) as {
    logits: Tensor;
  };
  const logits = output.logits.data as Float32Array;
  let best: string | null = null;
  let bestScore = -Infinity;
  for (const [token, id] of Object.entries(config.lang_to_id)) {
    const score = logits[id] ?? -Infinity;
    if (score > bestScore) {
      bestScore = score;
      best = token;
    }
  }
  // "<|es|>" → "es"
  return best ? best.replace(/^<\|/, '').replace(/\|>$/, '') : null;
}

async function transcribe(request: Extract<WorkerRequest, { type: 'transcribe' }>) {
  const asr = await load(request.model);
  const { audio } = request;
  const windowSize = SAMPLE_RATE * WINDOW_SECONDS;
  const count = Math.max(1, Math.ceil(audio.length / windowSize));
  let language = request.language;
  if (!language) {
    try {
      language = await detectLanguage(asr, audio.subarray(0, windowSize));
    } catch {
      language = null;
    }
    post({ type: 'language', code: language });
  }
  for (let index = 0; index < count; index++) {
    const start = index * windowSize;
    const slice = audio.subarray(start, Math.min(audio.length, start + windowSize));
    const offset = start / SAMPLE_RATE;
    const windowEnd = offset + slice.length / SAMPLE_RATE;
    post({ type: 'progress', index, count });
    const output = await asr(slice, {
      return_timestamps: true,
      ...(language ? { language } : {}),
      task: request.translate ? 'translate' : 'transcribe',
    });
    const chunks = (output.chunks ?? []).map((c) => ({
      text: c.text,
      timestamp: [c.timestamp[0] ?? 0, c.timestamp[1] ?? null] as [number, number | null],
    }));
    post({ type: 'window', index, count, offset, windowEnd, chunks });
  }
  post({ type: 'done' });
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type !== 'transcribe') return;
  transcribe(event.data).catch((error: unknown) => {
    post({
      type: 'error',
      message: error instanceof Error ? error.message : 'Speech recognition failed',
    });
  });
});

/** Browser-only media helpers for the caption generator. */
import { cueAt, type Cue } from '@/lib/tools/captions';

/**
 * Decodes the audio track of a video or audio file to mono 16 kHz samples, the input Whisper
 * expects. decodeAudioData resamples to its context's rate, so an offline context at 16 kHz does
 * the conversion.
 */
export async function decodeAudio(file: File): Promise<Float32Array> {
  const data = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const buffer = await ctx.decodeAudioData(data);
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < channel.length; i++)
      mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / buffer.numberOfChannels;
  }
  return mono;
}

type Ctx2D = OffscreenCanvasRenderingContext2D;

/** Splits text into lines that fit `maxWidth`, keeping existing line breaks. */
function wrap(ctx: Ctx2D, text: string, maxWidth: number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  });
}

/** Draws a caption the way players show them: white text on a translucent box near the bottom. */
export function drawCaption(ctx: Ctx2D, text: string, width: number, height: number) {
  const size = Math.max(14, Math.round(height * 0.05));
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const lines = wrap(ctx, text, width * 0.84);
  const lineHeight = Math.round(size * 1.3);
  const padX = Math.round(size * 0.5);
  const padY = Math.round(size * 0.25);
  let y = height - Math.round(height * 0.07) - lines.length * lineHeight;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect((width - w) / 2 - padX, y - padY, w + padX * 2, lineHeight + padY);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, width / 2, y + (lineHeight - size) / 2);
    y += lineHeight;
  }
}

/**
 * Re-encodes a video with the cues drawn onto every frame (MP4 output). Mediabunny is loaded only
 * when this runs. Returns a cancel function and a promise for the finished file.
 */
export async function burnIn(
  file: File,
  cues: Cue[],
  onProgress: (progress: number) => void,
): Promise<{ cancel: () => Promise<void>; done: Promise<Blob> }> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const target = new mb.BufferTarget();
  const output = new mb.Output({
    format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  let canvas: OffscreenCanvas | null = null;
  let ctx: Ctx2D | null = null;
  const avc = await mb.canEncodeVideo('avc');
  const conversion = await mb.Conversion.init({
    input,
    output,
    video: {
      codec: avc ? 'avc' : undefined,
      quality: new mb.Quality('high'),
      allowTransformationMetadata: false,
      process: (sample) => {
        const w = sample.displayWidth;
        const h = sample.displayHeight;
        if (!canvas || canvas.width !== w || canvas.height !== h) {
          canvas = new OffscreenCanvas(w, h);
          ctx = canvas.getContext('2d');
        }
        if (!ctx) return sample;
        sample.draw(ctx, 0, 0, w, h);
        const cue = cueAt(cues, sample.timestamp);
        if (cue) drawCaption(ctx, cue.text, w, h);
        return canvas;
      },
    },
    showWarnings: false,
  });
  if (!conversion.isValid) {
    input.dispose();
    throw new Error(
      'Your browser cannot re-encode this video. Burn-in needs WebCodecs video encoding (current Chrome or Edge work best).',
    );
  }
  conversion.onProgress = onProgress;
  const done = conversion
    .execute()
    .then(() => {
      if (!target.buffer) throw new Error('The encoder produced no output.');
      return new Blob([target.buffer], { type: 'video/mp4' });
    })
    .finally(() => input.dispose());
  return { cancel: () => conversion.cancel(), done };
}

'use client';

import LockOutlined from '@mui/icons-material/LockOutlined';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Button,
  FileDropzone,
  formatBytes,
  SegmentedControl,
  SliderNumberInput,
} from '@vaultstream/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  averageKbps,
  BITRATE_MAX_KBPS,
  BITRATE_MIN_KBPS,
  compressedName,
  estimateBytes,
  outputSize,
  presetBitrate,
  QUALITY_PRESETS,
  savedPercent,
  type MaxHeight,
  type QualityPreset,
} from '@/lib/tools/compress';
import { formatKbps } from '@/lib/tools/bandwidth';

import { DownloadLink, hasWebCodecs, Notice, Panel, Progress, ResultTile } from './parts';

/** What we learned about the chosen file. */
interface SourceInfo {
  duration: number;
  width: number;
  height: number;
  videoCodec: string | null;
  hasAudio: boolean;
}

type Status = 'idle' | 'probing' | 'ready' | 'working' | 'done' | 'error';
type Support = 'checking' | 'yes' | 'no';

interface Result {
  url: string;
  size: number;
  name: string;
}

const MAX_SIZE = 4 * 1024 ** 3;
const HEIGHTS: { value: MaxHeight; label: string }[] = [
  { value: 'original', label: 'Keep original size' },
  { value: 2160, label: 'Up to 2160p (4K)' },
  { value: 1080, label: 'Up to 1080p' },
  { value: 720, label: 'Up to 720p' },
  { value: 480, label: 'Up to 480p' },
];

const duration = (s: number) => {
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const sec = String(total % 60).padStart(2, '0');
  return m >= 60
    ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${sec}`
    : `${m}:${sec}`;
};

/**
 * In-browser video compressor. Mediabunny demuxes the file and drives the browser's WebCodecs
 * encoder; the library is loaded only when a file is chosen. Without WebCodecs the tool still
 * reads the file and estimates the output size, and explains what is missing.
 */
export function VideoCompressor() {
  const [support, setSupport] = useState<Support>('checking');
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<SourceInfo | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<QualityPreset | 'custom'>('medium');
  const [customKbps, setCustomKbps] = useState(2500);
  const [maxHeight, setMaxHeight] = useState<MaxHeight>('original');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const cancelRef = useRef<(() => Promise<void>) | null>(null);
  const resultUrl = useRef<string | null>(null);

  useEffect(() => setSupport(hasWebCodecs() ? 'yes' : 'no'), []);

  const clearResult = useCallback(() => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null;
    setResult(null);
  }, []);

  // Free the output and stop any running job when leaving the page.
  useEffect(
    () => () => {
      void cancelRef.current?.();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    [],
  );

  const size = info ? outputSize(info.width, info.height, maxHeight) : null;
  const targetKbps =
    preset === 'custom' ? customKbps : presetBitrate(preset, size?.width ?? 0, size?.height ?? 0);
  const estimate = info ? estimateBytes(info.duration, targetKbps, info.hasAudio ? 128 : 0) : 0;
  const sourceKbps = file && info ? averageKbps(file.size, info.duration) : 0;
  const busy = status === 'probing' || status === 'working';

  const choose = async (accepted: File[], rejected: { file: File; reason: string }[]) => {
    clearResult();
    if (rejected[0]) {
      setStatus('error');
      setError(`${rejected[0].file.name}: ${rejected[0].reason}.`);
      return;
    }
    const next = accepted[0];
    if (!next) return;
    setFile(next);
    setInfo(null);
    setError(null);
    setStatus('probing');
    try {
      const mb = await import('mediabunny');
      const input = new mb.Input({ source: new mb.BlobSource(next), formats: mb.ALL_FORMATS });
      try {
        const video = await input.getPrimaryVideoTrack();
        if (!video) throw new Error('no-video');
        const audio = await input.getPrimaryAudioTrack();
        setInfo({
          duration: await input.computeDuration(),
          width: video.displayWidth,
          height: video.displayHeight,
          videoCodec: video.codec,
          hasAudio: Boolean(audio),
        });
        setStatus('ready');
      } finally {
        input.dispose();
      }
    } catch (e) {
      setStatus('error');
      setError(
        e instanceof Error && e.message === 'no-video'
          ? 'This file has no video track. Choose a video file.'
          : 'We could not read this file. Try an MP4, MOV, WebM or MKV video.',
      );
    }
  };

  const compress = async () => {
    if (!file || !info || !size) return;
    clearResult();
    setError(null);
    setProgress(0);
    setStatus('working');
    let cancelled = false;
    let dispose = () => {};
    try {
      const mb = await import('mediabunny');
      const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
      dispose = () => input.dispose();
      const target = new mb.BufferTarget();
      const output = new mb.Output({
        format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
        target,
      });
      const quality = new mb.Quality({ bitrate: targetKbps * 1000 });
      const avc = await mb.canEncodeVideo('avc', { ...size, quality });
      const conversion = await mb.Conversion.init({
        input,
        output,
        video: {
          codec: avc ? 'avc' : undefined,
          quality,
          height: size.height < info.height ? size.height : undefined,
          forceTranscode: true,
        },
        audio: { quality: new mb.Quality({ bitrate: 128_000 }) },
        showWarnings: false,
      });
      if (!conversion.isValid) {
        const reasons = conversion.discardedTracks.map((d) => d.reason);
        throw new Error(
          reasons.includes('no_encodable_target_codec')
            ? 'Your browser has no video encoder this tool can use for MP4. Try a recent Chrome or Edge.'
            : reasons.includes('undecodable_source_codec')
              ? `Your browser cannot decode this video${info.videoCodec ? ` (${info.videoCodec})` : ''}. Try converting it in another app first, or use a different browser.`
              : 'This file cannot be converted in the browser.',
        );
      }
      cancelRef.current = async () => {
        cancelled = true;
        await conversion.cancel();
      };
      conversion.onProgress = (p) => setProgress(p);
      await conversion.execute();
      if (!target.buffer) throw new Error('The encoder produced no output.');
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      resultUrl.current = url;
      setResult({ url, size: blob.size, name: compressedName(file.name) });
      setStatus('done');
    } catch (e) {
      if (cancelled) {
        setStatus('ready');
        setError(null);
      } else {
        setStatus('error');
        setError(
          e instanceof Error && e.message
            ? e.message
            : 'Compression failed. Your device may have run out of memory; try a lower resolution.',
        );
      }
    } finally {
      cancelRef.current = null;
      dispose();
    }
  };

  const reset = () => {
    clearResult();
    setFile(null);
    setInfo(null);
    setError(null);
    setStatus('idle');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex min-h-[3.25rem] items-center">
        {support === 'no' ? (
          <Notice tone="warning" title="This browser cannot compress video" className="w-full">
            Compression uses WebCodecs, which this browser does not provide. You can still choose a
            file to see its details and an estimated compressed size; it is never uploaded. To
            compress it, open this page in a current version of Chrome, Edge, Safari or Firefox.
          </Notice>
        ) : (
          <p className="flex items-center gap-2 text-sm text-text-muted">
            <LockOutlined fontSize="small" aria-hidden className="text-primary" />
            Your video is processed on this device. It is never uploaded.
          </p>
        )}
      </div>

      <Panel title="1. Choose a video">
        {file ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-semibold text-text">{file.name}</p>
              <p className="text-sm text-text-muted">
                {formatBytes(file.size)}
                {info
                  ? ` · ${info.width}×${info.height} · ${duration(info.duration)}${
                      sourceKbps ? ` · about ${formatKbps(Math.round(sourceKbps))}` : ''
                    }`
                  : status === 'probing'
                    ? ' · reading…'
                    : ''}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={reset} disabled={status === 'working'}>
              Choose another file
            </Button>
          </div>
        ) : (
          <FileDropzone
            multiple={false}
            accept={['video/*', '.mkv', '.mov', '.mp4', '.webm']}
            maxSize={MAX_SIZE}
            title="Drop a video here or click to choose one"
            hint="MP4, MOV, WebM or MKV, up to 4 GB. Large files need plenty of free memory."
            onFiles={(a, r) => void choose(a, r)}
          />
        )}
        {status === 'error' && error ? (
          <Notice tone="danger" title="Something went wrong" className="mt-4">
            {error}
          </Notice>
        ) : null}
      </Panel>

      <Panel title="2. Pick a quality">
        <div className="flex flex-col gap-6">
          <div>
            <SegmentedControl<QualityPreset | 'custom'>
              aria-label="Quality"
              value={preset}
              onChange={setPreset}
              options={[
                ...QUALITY_PRESETS.map((p) => ({ value: p.value, label: p.label })),
                { value: 'custom' as const, label: 'Custom' },
              ]}
            />
            <p className="mt-2 text-xs text-text-muted">
              {preset === 'custom'
                ? 'Set the video bitrate yourself.'
                : `${QUALITY_PRESETS.find((p) => p.value === preset)?.hint}: about ${formatKbps(targetKbps)} at ${size ? `${size.height}p` : '1080p'}.`}
            </p>
          </div>
          {preset === 'custom' ? (
            <SliderNumberInput
              label="Video bitrate"
              unit="kbps"
              value={customKbps}
              onChange={setCustomKbps}
              min={BITRATE_MIN_KBPS}
              max={BITRATE_MAX_KBPS}
              step={50}
              formatValue={formatKbps}
              helperText="From 200 kbps to 25 Mbps. Audio is kept at 128 kbps."
            />
          ) : null}
          <TextField
            select
            label="Resolution"
            size="small"
            value={String(maxHeight)}
            onChange={(e) =>
              setMaxHeight(
                e.target.value === 'original' ? 'original' : (Number(e.target.value) as MaxHeight),
              )
            }
            sx={{ maxWidth: 280 }}
            helperText="Lowering the resolution saves the most space. Videos are never enlarged."
          >
            {HEIGHTS.map((h) => (
              <MenuItem key={String(h.value)} value={String(h.value)}>
                {h.label}
              </MenuItem>
            ))}
          </TextField>
        </div>
      </Panel>

      <Panel title="3. Compress">
        <dl className="grid gap-3 sm:grid-cols-3">
          <ResultTile label="Before" value={file ? formatBytes(file.size) : '—'} />
          <ResultTile
            emphasis
            label={result ? 'After' : 'Estimated after'}
            value={result ? formatBytes(result.size) : info ? `~${formatBytes(estimate)}` : '—'}
          />
          <ResultTile
            label={result ? 'Saved' : 'Estimated saving'}
            value={
              file && (result || info)
                ? `${savedPercent(file.size, result ? result.size : estimate)}%`
                : '—'
            }
          />
        </dl>

        {info && !result && targetKbps >= sourceKbps * 0.9 ? (
          <Notice tone="warning" className="mt-4">
            The target bitrate is close to or above this file&apos;s current bitrate, so the result
            may not be smaller. Pick a lower quality or resolution.
          </Notice>
        ) : null}

        <div className="mt-5 min-h-[3.5rem]">
          {status === 'working' ? (
            <Progress
              label={progress > 0 ? 'Compressing…' : 'Starting the encoder…'}
              value={progress > 0 ? progress : null}
              detail="Keep this tab open. Speed depends on your device and the video length."
            />
          ) : result ? (
            <Notice tone="success" title="Done">
              {file?.name} went from {file ? formatBytes(file.size) : ''} to{' '}
              {formatBytes(result.size)}.
            </Notice>
          ) : (
            <p className="text-sm text-text-muted">
              {support === 'no'
                ? 'Compression is not available in this browser.'
                : file
                  ? 'Ready when you are.'
                  : 'Choose a video to begin.'}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          {status === 'working' ? (
            <Button variant="outline" onClick={() => void cancelRef.current?.()}>
              Cancel
            </Button>
          ) : (
            <Button
              onClick={() => void compress()}
              disabled={support !== 'yes' || !info || busy}
              loading={status === 'probing'}
            >
              {result ? 'Compress again' : 'Compress video'}
            </Button>
          )}
          {result ? (
            <DownloadLink href={result.url} fileName={result.name}>
              Download {result.name}
            </DownloadLink>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

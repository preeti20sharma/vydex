'use client';

import LockOutlined from '@mui/icons-material/LockOutlined';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { Badge, Button, FileDropzone, formatBytes, SegmentedControl } from '@vaultstream/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  captionFileName,
  cleanCues,
  cuesFromChunks,
  toSrt,
  toVtt,
  type Cue,
} from '@/lib/tools/captions';

import { DownloadLink, downloadBlob, hasWebCodecs, Notice, Panel, Progress } from '../parts';
import { CueEditor } from './CueEditor';
import { languageName, LANGUAGES, MODELS, type ModelChoice, type WorkerResponse } from './protocol';

type Phase = 'idle' | 'decoding' | 'loading' | 'transcribing' | 'done' | 'error';

interface Support {
  transcribe: boolean;
  burnIn: boolean;
}

const MAX_SIZE = 2 * 1024 ** 3;
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes > 1e8 ? 0 : 1)} MB`;

/**
 * AI caption generator. Audio is decoded on the main thread, then a Whisper model runs in a Web
 * Worker (transformers.js), which streams back timed text window by window. Cues are editable,
 * export to SRT or WebVTT, and can be burned into the video with Mediabunny (experimental).
 */
export function CaptionGenerator() {
  const [support, setSupport] = useState<Support | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [model, setModel] = useState<ModelChoice['value']>('fast');
  const [language, setLanguage] = useState('auto');
  const [translate, setTranslate] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<{ loaded: number; total: number; device: string }>({
    loaded: 0,
    total: 0,
    device: '',
  });
  const [windows, setWindows] = useState({ index: 0, count: 0 });
  /** Detected spoken language: undefined before detection, null when it failed. */
  const [detected, setDetected] = useState<string | null | undefined>(undefined);
  const [cues, setCues] = useState<Cue[]>([]);
  const [burn, setBurn] = useState<{
    status: 'idle' | 'working' | 'done' | 'error';
    progress: number;
    url: string | null;
    error: string | null;
  }>({ status: 'idle', progress: 0, url: null, error: null });
  const worker = useRef<Worker | null>(null);
  const burnCancel = useRef<(() => Promise<void>) | null>(null);
  const urls = useRef<{ file: string | null; burn: string | null }>({ file: null, burn: null });

  useEffect(() => {
    setSupport({
      transcribe: typeof Worker === 'function' && typeof OfflineAudioContext === 'function',
      burnIn: hasWebCodecs() && typeof OffscreenCanvas === 'function',
    });
    const owned = urls.current;
    return () => {
      worker.current?.terminate();
      void burnCancel.current?.();
      if (owned.file) URL.revokeObjectURL(owned.file);
      if (owned.burn) URL.revokeObjectURL(owned.burn);
    };
  }, []);

  const resetBurn = useCallback(() => {
    if (urls.current.burn) URL.revokeObjectURL(urls.current.burn);
    urls.current.burn = null;
    setBurn({ status: 'idle', progress: 0, url: null, error: null });
  }, []);

  const busy = phase === 'decoding' || phase === 'loading' || phase === 'transcribing';
  const choice = MODELS.find((m) => m.value === model) ?? MODELS[0]!;

  const choose = (accepted: File[], rejected: { file: File; reason: string }[]) => {
    if (rejected[0]) {
      setPhase('error');
      setError(`${rejected[0].file.name}: ${rejected[0].reason}.`);
      return;
    }
    const next = accepted[0];
    if (!next) return;
    if (urls.current.file) URL.revokeObjectURL(urls.current.file);
    const url = URL.createObjectURL(next);
    urls.current.file = url;
    resetBurn();
    setFile(next);
    setFileUrl(url);
    setCues([]);
    setError(null);
    setPhase('idle');
  };

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setPhase('idle');
  };

  const generate = async () => {
    if (!file) return;
    resetBurn();
    setCues([]);
    setError(null);
    setWindows({ index: 0, count: 0 });
    setDetected(undefined);
    setPhase('decoding');
    let audio: Float32Array;
    try {
      const { decodeAudio } = await import('./media');
      audio = await decodeAudio(file);
    } catch {
      setPhase('error');
      setError(
        'We could not read the audio in this file. Try an MP4, WebM, MP3, M4A or WAV file with an audio track.',
      );
      return;
    }
    if (audio.length === 0) {
      setPhase('error');
      setError('This file has no audio to transcribe.');
      return;
    }

    if (!worker.current) {
      worker.current = new Worker(new URL('./whisper.worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    const w = worker.current;
    setPhase('loading');
    setDownload({ loaded: 0, total: 0, device: '' });
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loading':
          setDownload({ loaded: msg.loaded, total: msg.total, device: msg.device });
          break;
        case 'ready':
          setDownload((d) => ({ ...d, device: msg.device }));
          setPhase('transcribing');
          break;
        case 'language':
          setDetected(msg.code);
          break;
        case 'progress':
          setWindows({ index: msg.index, count: msg.count });
          break;
        case 'window':
          setWindows({ index: msg.index + 1, count: msg.count });
          setCues((prev) => [...prev, ...cuesFromChunks(msg.chunks, msg.offset, msg.windowEnd)]);
          break;
        case 'done':
          setPhase('done');
          break;
        case 'error':
          setPhase('error');
          setError(
            `Speech recognition stopped: ${msg.message}. Check your connection (the model downloads on first use) or try the Fast model.`,
          );
          break;
      }
    };
    w.onerror = () => {
      setPhase('error');
      setError('The speech-recognition worker crashed. Your device may be low on memory.');
      worker.current?.terminate();
      worker.current = null;
    };
    w.postMessage(
      {
        type: 'transcribe',
        audio,
        model: choice.model,
        language: language === 'auto' ? null : language,
        translate,
      },
      [audio.buffer],
    );
  };

  const runBurnIn = async () => {
    if (!file) return;
    resetBurn();
    setBurn({ status: 'working', progress: 0, url: null, error: null });
    let cancelled = false;
    try {
      const { burnIn } = await import('./media');
      const job = await burnIn(file, cleanCues(cues), (progress) =>
        setBurn((b) => ({ ...b, progress })),
      );
      burnCancel.current = async () => {
        cancelled = true;
        await job.cancel();
      };
      const blob = await job.done;
      const url = URL.createObjectURL(blob);
      urls.current.burn = url;
      setBurn({ status: 'done', progress: 1, url, error: null });
    } catch (e) {
      setBurn({
        status: cancelled ? 'idle' : 'error',
        progress: 0,
        url: null,
        error: cancelled ? null : e instanceof Error ? e.message : 'Burn-in failed.',
      });
    } finally {
      burnCancel.current = null;
    }
  };

  const vttUrl = useMemo(
    () =>
      cues.length && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(new Blob([toVtt(cues)], { type: 'text/vtt' }))
        : null,
    [cues],
  );
  useEffect(() => () => (vttUrl ? URL.revokeObjectURL(vttUrl) : undefined), [vttUrl]);

  const exportAs = (format: 'srt' | 'vtt') => {
    const text = format === 'srt' ? toSrt(cues) : toVtt(cues);
    downloadBlob(
      new Blob([text], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }),
      captionFileName(file?.name ?? 'captions', format),
    );
  };

  const isVideo = file ? !file.type.startsWith('audio/') : false;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex min-h-[3.25rem] items-center">
        {support && !support.transcribe ? (
          <Notice
            tone="warning"
            title="This browser cannot run the speech model"
            className="w-full"
          >
            Caption generation needs Web Workers and Web Audio. Open this page in a current version
            of Chrome, Edge, Safari or Firefox. You can still add and export captions by hand.
          </Notice>
        ) : (
          <p className="flex items-center gap-2 text-sm text-text-muted">
            <LockOutlined fontSize="small" aria-hidden className="text-primary" />
            Speech recognition runs on this device. Your file is never uploaded.
          </p>
        )}
      </div>

      <Panel title="1. Choose a video or audio file">
        {file ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-semibold text-text">{file.name}</p>
              <p className="text-sm text-text-muted">{formatBytes(file.size)}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || burn.status === 'working'}
              onClick={() => {
                setFile(null);
                setCues([]);
                setPhase('idle');
                resetBurn();
              }}
            >
              Choose another file
            </Button>
          </div>
        ) : (
          <FileDropzone
            multiple={false}
            accept={['video/*', 'audio/*', '.mkv', '.m4a', '.mp3', '.wav']}
            maxSize={MAX_SIZE}
            title="Drop a video or audio file here or click to choose one"
            hint="MP4, WebM, MOV, MP3, M4A or WAV, up to 2 GB."
            onFiles={choose}
          />
        )}
      </Panel>

      <Panel title="2. Settings">
        <div className="flex flex-col gap-6">
          <div>
            <p className="mb-2 text-sm font-semibold text-text">Model</p>
            <SegmentedControl
              aria-label="Model"
              value={model}
              onChange={setModel}
              options={MODELS.map((m) => ({ value: m.value, label: m.label }))}
            />
            <p className="mt-2 text-xs text-text-muted">
              {choice.label}: {choice.size}, downloaded once and then cached by your browser.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <TextField
              select
              size="small"
              label="Spoken language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              sx={{ minWidth: 220 }}
            >
              <MenuItem value="auto">Detect automatically</MenuItem>
              {LANGUAGES.map((l) => (
                <MenuItem key={l.value} value={l.value}>
                  {l.label}
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              control={
                <Switch checked={translate} onChange={(e) => setTranslate(e.target.checked)} />
              }
              label="Translate to English"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            {busy ? (
              <Button variant="outline" onClick={stop}>
                Cancel
              </Button>
            ) : (
              <Button
                onClick={() => void generate()}
                disabled={!file || !support?.transcribe || burn.status === 'working'}
              >
                {cues.length ? 'Generate again' : 'Generate captions'}
              </Button>
            )}
          </div>
          <div className="min-h-[3.5rem]" aria-live="polite">
            {phase === 'decoding' ? (
              <Progress label="Reading the audio track…" value={null} />
            ) : phase === 'loading' ? (
              <Progress
                label={
                  download.total ? 'Downloading the speech model…' : 'Preparing the speech model…'
                }
                value={download.total ? download.loaded / download.total : null}
                detail={
                  download.total
                    ? `${mb(download.loaded)} of ${mb(download.total)}${download.device ? ` · running on ${download.device === 'webgpu' ? 'your GPU (WebGPU)' : 'your CPU (WebAssembly)'}` : ''}`
                    : 'The first run downloads the model. Later runs load it from your browser cache.'
                }
              />
            ) : phase === 'transcribing' ? (
              <Progress
                label="Transcribing…"
                value={windows.count ? windows.index / windows.count : null}
                detail={
                  windows.count
                    ? `Section ${Math.min(windows.index + 1, windows.count)} of ${windows.count} (30 seconds each)${detected ? ` · ${languageName(detected)}` : ''}`
                    : language === 'auto'
                      ? 'Identifying the spoken language…'
                      : undefined
                }
              />
            ) : phase === 'error' && error ? (
              <Notice tone="danger" title="Captions could not be generated">
                {error}
              </Notice>
            ) : phase === 'done' ? (
              <Notice tone="success" title="Captions ready">
                {cues.length} {cues.length === 1 ? 'cue' : 'cues'}.
                {detected ? ` Detected language: ${languageName(detected)}.` : ''} Review them
                below, then export.
              </Notice>
            ) : (
              <p className="text-sm text-text-muted">
                {file ? 'Ready when you are.' : 'Choose a file to begin.'}
              </p>
            )}
          </div>
        </div>
      </Panel>

      <Panel
        title="3. Review and export"
        description="Fix names and jargon, adjust timing, then download."
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={!cues.length || busy}
              onClick={() => exportAs('srt')}
            >
              Download SRT
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!cues.length || busy}
              onClick={() => exportAs('vtt')}
            >
              Download VTT
            </Button>
          </div>
        }
      >
        {fileUrl && isVideo ? (
          <div className="mb-5 overflow-hidden rounded-xl bg-black">
            <video
              key={fileUrl}
              src={fileUrl}
              controls
              playsInline
              preload="metadata"
              className="aspect-video w-full"
            >
              {vttUrl ? (
                <track
                  key={vttUrl}
                  kind="captions"
                  src={vttUrl}
                  srcLang="en"
                  label="Generated"
                  default
                />
              ) : null}
            </video>
          </div>
        ) : null}
        <CueEditor cues={cues} onChange={setCues} loading={busy} />
      </Panel>

      <Panel
        title="4. Burn captions into the video"
        description="Draws the captions onto every frame and saves a new MP4. Useful for social platforms that ignore caption files."
        action={<Badge tone="warning" label="Experimental" />}
      >
        {support && !support.burnIn ? (
          <Notice tone="warning">
            Burn-in needs WebCodecs video encoding, which this browser does not provide. Caption
            files still work everywhere.
          </Notice>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="min-h-[2.5rem]">
              {burn.status === 'working' ? (
                <Progress
                  label={
                    burn.progress ? 'Rendering captions onto the video…' : 'Starting the encoder…'
                  }
                  value={burn.progress || null}
                />
              ) : burn.status === 'error' && burn.error ? (
                <Notice tone="danger" title="Burn-in failed">
                  {burn.error}
                </Notice>
              ) : (
                <p className="text-sm text-text-muted">
                  {!isVideo && file
                    ? 'Burn-in needs a video file.'
                    : 'Takes about as long as compressing the video. Keep this tab open.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              {burn.status === 'working' ? (
                <Button variant="outline" onClick={() => void burnCancel.current?.()}>
                  Cancel
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={!file || !isVideo || !cues.length || busy || !support?.burnIn}
                  onClick={() => void runBurnIn()}
                >
                  Burn in captions
                </Button>
              )}
              {burn.url && file ? (
                <DownloadLink
                  href={burn.url}
                  fileName={`${file.name.replace(/\.[^./\\]+$/, '') || 'video'}-captioned.mp4`}
                >
                  Download captioned video
                </DownloadLink>
              ) : null}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

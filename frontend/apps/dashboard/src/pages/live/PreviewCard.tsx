/**
 * The real player on a preview OTP (no domain check, short TTL), and what protects the stream and
 * its recordings.
 */
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import PlayCircleOutlineRounded from '@mui/icons-material/PlayCircleOutlineRounded';
import PublicRounded from '@mui/icons-material/PublicRounded';
import VideoLibraryRounded from '@mui/icons-material/VideoLibraryRounded';
import Alert from '@mui/material/Alert';
import type { WatermarkLayer } from '@vaultstream/player-sdk';
import { Button, Card, CardHeader } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import { PlayerPreview } from '../../components/PlayerPreview';
import {
  CHAT_MODE_LABEL,
  liveErrorMessage,
  useLivePreviewOtp,
  type LiveStream,
} from '../../lib/live';

/**
 * Sample streams (seed data) look live but no encoder sends them video, so a real session is
 * refused (`sample_stream`). Show the player in demo mode with the stream's watermark instead,
 * and say why.
 */
function SamplePreview({ stream }: { stream: LiveStream }) {
  const watermark = Array.isArray(stream.watermark)
    ? (stream.watermark as WatermarkLayer[])
    : undefined;
  return (
    <Card>
      <CardHeader
        title="Preview"
        description="What viewers see, with your player, watermark and chat."
      />
      <PlayerPreview watermark={watermark} title={`Demo preview of ${stream.title}`} />
      <Alert severity="info" className="mt-3">
        This is a sample stream, so no encoder is sending video and there is nothing to play. The
        preview runs the player in demo mode with this stream’s watermark. Connect OBS to a stream
        of your own to watch a real broadcast here.
      </Alert>
    </Card>
  );
}

export function PreviewCard({ stream }: { stream: LiveStream }) {
  if (stream.is_sample) return <SamplePreview stream={stream} />;
  return <LivePreview stream={stream} />;
}

function LivePreview({ stream }: { stream: LiveStream }) {
  const preview = useLivePreviewOtp(stream.id);
  const live = stream.status === 'live';
  return (
    <Card>
      <CardHeader
        title="Preview"
        description="What viewers see, with your player, watermark and chat."
        action={
          preview.data ? (
            <Button
              variant="ghost"
              size="sm"
              loading={preview.isPending}
              onClick={() => preview.mutate()}
            >
              Reload
            </Button>
          ) : null
        }
      />
      {preview.data ? (
        <PlayerPreview src={preview.data.player_url} title={`Preview of ${stream.title}`} />
      ) : (
        <div className="grid aspect-video place-items-center rounded-2xl border border-border bg-black p-6 text-center text-white">
          <div className="grid justify-items-center gap-3">
            <p className="max-w-sm text-sm text-white/75">
              {live
                ? 'The stream is live. Start a preview to watch it here.'
                : 'The preview plays once your encoder is connected and the stream is live.'}
            </p>
            <Button
              startIcon={<PlayCircleOutlineRounded />}
              loading={preview.isPending}
              onClick={() => preview.mutate()}
            >
              Start preview
            </Button>
          </div>
        </div>
      )}
      {preview.error ? (
        <Alert severity="error" className="mt-3">
          {liveErrorMessage(preview.error)}
        </Alert>
      ) : null}
    </Card>
  );
}

function Point({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"
      >
        {icon}
      </span>
      <span className="grid gap-0.5">
        <span className="text-sm font-semibold text-text">{title}</span>
        <span className="text-sm text-text-muted">{children}</span>
      </span>
    </li>
  );
}

export function ProtectionCard({ stream }: { stream: LiveStream }) {
  const domains = Array.isArray(stream.domains) ? (stream.domains as string[]) : [];
  return (
    <Card>
      <CardHeader title="How this stream is protected" />
      <ul className="m-0 grid list-none gap-4 p-0">
        <Point icon={<LockRounded fontSize="small" />} title="Encrypted live playback">
          Viewers get AES-128 encrypted HLS through a one-time OTP from your server, with your
          watermark over the video.
        </Point>
        <Point icon={<PublicRounded fontSize="small" />} title="Domain restriction">
          {domains.length
            ? `Plays only on ${domains.join(', ')}.`
            : 'Plays only where your OTP or account whitelist allows. Add domains in Settings.'}
        </Point>
        <Point icon={<ChatBubbleOutlineRounded fontSize="small" />} title="Chat">
          {stream.chat_mode === 'off'
            ? 'Chat is off for this stream.'
            : `${CHAT_MODE_LABEL[stream.chat_mode]} chat, moderated from the Chat tab.`}
        </Point>
        <Point icon={<VideoLibraryRounded fontSize="small" />} title="Recording">
          {stream.record
            ? 'Each broadcast becomes an encrypted video with your watermark, in the “Live recordings” folder.'
            : 'Recording is off. Turn it on in Settings to keep each broadcast as an encrypted video.'}
        </Point>
      </ul>
    </Card>
  );
}

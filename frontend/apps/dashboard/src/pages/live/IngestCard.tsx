/**
 * Ingest settings with key rotation, and short OBS / vMix connect guides. The key is masked; a
 * rotation shows the new one once.
 */
import AutorenewRounded from '@mui/icons-material/AutorenewRounded';
import { Button, Card, CardHeader, Dialog, SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatDateTime } from '../../lib/format';
import { liveErrorMessage, useRotateKey, type LiveStream, type RotatedKey } from '../../lib/live';
import { IngestDetails } from './IngestDetails';

export function IngestCard({ stream, canManage }: { stream: LiveStream; canManage: boolean }) {
  const rotate = useRotateKey(stream.id);
  const [confirming, setConfirming] = useState(false);
  const [rotated, setRotated] = useState<RotatedKey | null>(null);

  return (
    <Card>
      <CardHeader
        title="Ingest"
        description={
          stream.key_rotated_at
            ? `Key last rotated ${formatDateTime(stream.key_rotated_at)}.`
            : 'Publish over RTMP or SRT. Each stream has its own key.'
        }
        action={
          canManage ? (
            <Button
              variant="outline"
              size="sm"
              startIcon={<AutorenewRounded />}
              onClick={() => setConfirming(true)}
            >
              Rotate key
            </Button>
          ) : null
        }
      />
      <IngestDetails ingest={stream.ingest} />
      <ConfirmDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          rotate.reset();
        }}
        title="Rotate the stream key?"
        description="The current key stops working: encoders can’t connect with it again. You’ll see the new key once, so have your encoder settings open."
        confirmLabel="Rotate key"
        variant="destructive"
        loading={rotate.isPending}
        error={rotate.error ? liveErrorMessage(rotate.error) : null}
        onConfirm={() =>
          rotate.mutate(undefined, {
            onSuccess: (result) => {
              setConfirming(false);
              setRotated(result);
            },
          })
        }
      />
      <Dialog
        open={!!rotated}
        onClose={() => setRotated(null)}
        maxWidth="sm"
        title="New stream key"
        description="Update your encoder with the new key before you go live again."
        actions={<Button onClick={() => setRotated(null)}>Done</Button>}
      >
        {rotated ? (
          <IngestDetails ingest={rotated.ingest} revealedKey={rotated.stream_key} />
        ) : null}
      </Dialog>
    </Card>
  );
}

type Encoder = 'obs' | 'vmix';

const GUIDES: Record<Encoder, string[]> = {
  obs: [
    'Open Settings, then Stream. Set Service to Custom.',
    'Paste the RTMP server into Server and the stream key into Stream Key.',
    'In Output, choose Advanced mode. Set the keyframe interval to 2 s, the encoder to x264 or your hardware encoder, and the bitrate to 4,000–6,000 Kbps for 1080p.',
    'In Audio, use 48 kHz. AAC at 128–160 Kbps is plenty.',
    'Click Start Streaming. The status here turns Live within a few seconds.',
  ],
  vmix: [
    'Click the cog next to Stream to open Streaming Settings.',
    'Choose Custom RTMP Server as the destination.',
    'Paste the RTMP server into URL and the stream key into Stream Name or Key.',
    'Pick an H.264 quality preset, then set the keyframe interval to 2 s in the encoder options.',
    'Click Start. For SRT, choose SRT as the destination and paste the SRT URL instead.',
  ],
};

export function ConnectGuide() {
  const [encoder, setEncoder] = useState<Encoder>('obs');
  return (
    <Card>
      <CardHeader
        title="Connect your encoder"
        description="Any RTMP or SRT encoder works. These steps cover the two most common."
        action={
          <SegmentedControl
            aria-label="Encoder"
            size="sm"
            value={encoder}
            onChange={setEncoder}
            options={[
              { value: 'obs', label: 'OBS' },
              { value: 'vmix', label: 'vMix' },
            ]}
          />
        }
      />
      <ol className="grid list-decimal gap-2 pl-5 text-sm text-text">
        {GUIDES[encoder].map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </Card>
  );
}

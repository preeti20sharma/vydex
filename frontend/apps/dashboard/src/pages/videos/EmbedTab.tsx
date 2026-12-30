/**
 * Embed tab of the video drawer. Two ways to put a video on a site: a ready-made link anyone on
 * the page can play (created and revoked here), or one link per viewer from the customer's server.
 */
import Alert from '@mui/material/Alert';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Button,
  Card,
  CodeBlock,
  Dialog,
  EmptyState,
  ErrorState,
  SkeletonText,
  useToast,
} from '@vaultstream/ui';
import { useState } from 'react';
import { Link } from 'react-router';

import { FormAlert } from '../../components/FormAlert';
import type { QuickEmbed, VideoDetail } from '../../lib/api';
import { splitSites, useRegisteredSites } from '../../lib/security';
import { formatDate, useCreateEmbed, useEmbeds, useRevokeEmbed } from '../../lib/videos';
import {
  iframeCode,
  pageControlCode,
  serverSamples,
  withOptions,
  type PlayerOptions,
} from './embed';

const API_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:8000';
const PLAYER_URL =
  (import.meta.env.VITE_PLAYER_URL as string | undefined) || 'http://localhost:5174';

const EXPIRY = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
];

interface Created {
  url: string;
  options: PlayerOptions;
}

function CreateForm({ video, onCreated }: { video: VideoDetail; onCreated: (c: Created) => void }) {
  const create = useCreateEmbed(video.id);
  const { data: registered } = useRegisteredSites();
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(30);
  const [domains, setDomains] = useState('');
  const [watermark, setWatermark] = useState('');
  const [autoplay, setAutoplay] = useState(false);
  const [loop, setLoop] = useState(false);
  const [startTime, setStartTime] = useState('');

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(
          { label, days, domains, watermark },
          {
            onSuccess: (made) => {
              onCreated({
                url: made.player_url,
                options: { autoplay, loop, startTime: Math.max(0, Number(startTime) || 0) },
              });
              setLabel('');
            },
          },
        );
      }}
    >
      <FormAlert messages={create.error ? [create.error.message] : []} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Name (optional)"
          placeholder="Course page"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 80 } }}
        />
        <TextField
          select
          label="Works for"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {EXPIRY.map((e) => (
            <MenuItem key={e.days} value={e.days}>
              {e.label}
            </MenuItem>
          ))}
        </TextField>
      </div>
      <TextField
        label="Allowed websites"
        placeholder="example.com, *.example.org"
        value={domains}
        onChange={(e) => setDomains(e.target.value)}
        helperText={
          registered?.length
            ? `Separate with commas. Left empty, the code works on all your registered websites: ${registered.join(', ')}.`
            : 'Separate with commas. Left empty, the code works on every website.'
        }
      />
      {registered?.length === 0 && !splitSites(domains).length ? (
        <Alert severity="warning">
          This code will play on any website it is copied to. Fill in the box above, or{' '}
          <Link to="/security" className="font-medium underline">
            register your websites
          </Link>{' '}
          once for all your videos.
        </Alert>
      ) : null}
      <TextField
        label="Watermark text (optional)"
        value={watermark}
        onChange={(e) => setWatermark(e.target.value)}
        helperText="Moves around over the video. {ip} and {date} are filled in for each viewer."
        slotProps={{ htmlInput: { maxLength: 200 } }}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <FormControlLabel
          control={<Checkbox checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />}
          label="Autoplay"
        />
        <FormControlLabel
          control={<Checkbox checked={loop} onChange={(e) => setLoop(e.target.checked)} />}
          label="Loop"
        />
        <TextField
          type="number"
          size="small"
          label="Start at (seconds)"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
          slotProps={{
            htmlInput: { min: 0, max: Math.floor(video.duration ?? 0) || undefined },
          }}
          className="w-44"
        />
      </div>
      <div>
        <Button type="submit" loading={create.isPending}>
          Create embed code
        </Button>
      </div>
    </form>
  );
}

function ActiveLinks({ video }: { video: VideoDetail }) {
  const toast = useToast();
  const embeds = useEmbeds(video.id);
  const { data: registered } = useRegisteredSites();
  const revoke = useRevokeEmbed(video.id);
  const [revoking, setRevoking] = useState<QuickEmbed | null>(null);

  if (embeds.isPending) return <SkeletonText lines={3} />;
  if (embeds.isError) return <ErrorState onRetry={() => void embeds.refetch()} />;
  if (!embeds.data.length)
    return (
      <EmptyState
        compact
        title="No active embed codes"
        description="Codes you create appear here, so you can switch them off."
      />
    );

  const anywhere = registered?.length ? 'All registered websites' : 'Any website';
  const name = (e: QuickEmbed) => e.label || 'Untitled embed';
  return (
    <>
      <ul className="grid gap-3">
        {embeds.data.map((e) => (
          <li
            key={e.id}
            className="flex items-start justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
          >
            <div className="min-w-0 text-sm">
              <p className="truncate font-medium text-text">{name(e)}</p>
              <p className="break-words text-text-muted">
                {e.domains.length ? e.domains.join(', ') : anywhere} · until{' '}
                {formatDate(e.expires_at)} ·{' '}
                {e.last_used_at ? `last played ${formatDate(e.last_used_at)}` : 'not played yet'}
              </p>
              {e.watermark ? (
                <p className="break-words text-text-muted">Watermark: {e.watermark}</p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Revoke ${name(e)}`}
              onClick={() => setRevoking(e)}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Revoke this embed code?"
        description="Pages using it stop playing the video. This can’t be undone. People already watching can finish."
        maxWidth="xs"
        actions={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={revoke.isPending}
              onClick={() =>
                revoking &&
                revoke.mutate(revoking.id, {
                  onSuccess: () => {
                    setRevoking(null);
                    toast.success('Embed code revoked.');
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Revoke
            </Button>
          </>
        }
      />
    </>
  );
}

export function EmbedTab({ video, canEdit }: { video: VideoDetail; canEdit: boolean }) {
  const [created, setCreated] = useState<Created | null>(null);

  if (video.deleted_at || video.status !== 'ready')
    return (
      <Card padding="md">
        <EmptyState
          compact
          title="Not ready to embed"
          description={
            video.deleted_at
              ? 'Restore this video from the trash first.'
              : 'You can embed this video once it has finished processing.'
          }
        />
      </Card>
    );

  const perViewer = iframeCode(
    `${PLAYER_URL.replace(/\/$/, '')}/v1/?otp=OTP&playbackInfo=PLAYBACK_INFO`,
    video.title,
  );

  return (
    <div className="grid gap-8">
      {canEdit ? (
        <>
          <section className="grid gap-4">
            <div>
              <h3 className="text-sm font-semibold text-text">Quick embed</h3>
              <p className="text-sm text-text-muted">
                Paste one code into your website. Everyone who can open that page can watch.
              </p>
            </div>
            {created ? (
              <div className="grid gap-3">
                <CodeBlock
                  title="Embed code"
                  samples={[
                    {
                      label: 'embed',
                      language: 'html',
                      code: iframeCode(withOptions(created.url, created.options), video.title),
                    },
                  ]}
                />
                <p role="status" className="text-sm text-text-muted">
                  Copy this now. For safety we don’t keep it, so it can’t be shown again.
                </p>
                <div>
                  <Button size="sm" variant="outline" onClick={() => setCreated(null)}>
                    Create another
                  </Button>
                </div>
              </div>
            ) : (
              <CreateForm video={video} onCreated={setCreated} />
            )}
          </section>
          <section className="grid gap-4">
            <h3 className="text-sm font-semibold text-text">Active embed codes</h3>
            <ActiveLinks video={video} />
          </section>
        </>
      ) : null}
      <section className="grid gap-4">
        <div>
          <h3 className="text-sm font-semibold text-text">One link per viewer</h3>
          <p className="text-sm text-text-muted">
            The safer choice for paid content. Your server asks for a new link each time a signed-in
            viewer opens the page. A copied link does not play for anyone else, and the viewer’s
            email (or name or user ID) moves over the video. This needs an{' '}
            <Link to="/developers" className="font-medium text-primary underline">
              API key
            </Link>
            .
          </p>
        </div>
        <CodeBlock
          title="1. Your server"
          samples={serverSamples(API_URL, video.id)}
          storageKey="vs-code-language"
        />
        <CodeBlock
          title="2. Your page"
          samples={[{ label: 'page', language: 'html', code: perViewer }]}
        />
      </section>
      <section className="grid gap-4">
        <div>
          <h3 className="text-sm font-semibold text-text">Control the player from your page</h3>
          <p className="text-sm text-text-muted">
            Optional. Add this after the embed code to play, pause and jump from your own buttons,
            or to save how far a viewer got.
          </p>
        </div>
        <CodeBlock
          title="player.js"
          samples={[{ label: 'player.js', language: 'html', code: pageControlCode(PLAYER_URL) }]}
        />
      </section>
    </div>
  );
}

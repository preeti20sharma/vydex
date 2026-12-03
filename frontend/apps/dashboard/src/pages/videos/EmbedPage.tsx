/**
 * Embed codes for one video: server-side OTPs in six languages, Quick embed links made here, and
 * guides for WordPress, Moodle, React and apps.
 */
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import LinkOffRounded from '@mui/icons-material/LinkOffRounded';
import PlayCircleOutlineRounded from '@mui/icons-material/PlayCircleOutlineRounded';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import type { WatermarkLayer } from '@vaultstream/player-sdk';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CodeBlock,
  DataTable,
  Dialog,
  ErrorState,
  SkeletonText,
  TabPanel,
  Tabs,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useMemo, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';

import { ButtonLink } from '../../components/ButtonLink';
import { PlayerPreview } from '../../components/PlayerPreview';
import { WatermarkBuilder } from '../../components/WatermarkBuilder';
import { ApiError } from '../../lib/api';
import { can } from '../../lib/permissions';
import {
  useCreateQuickEmbed,
  usePlayerProfiles,
  usePreviewOtp,
  useQuickEmbeds,
  useRevokeQuickEmbed,
  useWatermarkTemplates,
  type CreatedQuickEmbed,
  type IpGeo,
  type QuickEmbed,
} from '../../lib/playback';
import { useMe } from '../../lib/queries';
import { formatDate, useVideo } from '../../lib/videos';
import { sampleLayers } from '../../lib/watermark';
import {
  appWebViewCode,
  iframeCode,
  OTP_OPTIONS,
  otpRequestSamples,
  PLAYER_PARAMS,
  playerJsCode,
  playerSrc,
  reactCode,
  TEMPLATE_SRC,
  wordpressCode,
} from './embedSnippets';

type Target = 'wordpress' | 'backend' | 'quick' | 'apps' | 'moodle' | 'react' | 'others';

const TARGETS: { value: Target; label: string }[] = [
  { value: 'wordpress', label: 'WordPress' },
  { value: 'backend', label: 'Custom backend' },
  { value: 'quick', label: 'Quick embed' },
  { value: 'apps', label: 'Apps' },
  { value: 'moodle', label: 'Moodle' },
  { value: 'react', label: 'React' },
  { value: 'others', label: 'Others' },
];

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-primary-soft text-xs text-primary">
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Reference({ rows }: { rows: { name: string; text: string }[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(9rem,auto)_1fr]">
      {rows.map((r) => (
        <div key={r.name} className="contents">
          <dt className="font-mono text-xs text-text">{r.name}</dt>
          <dd className="text-text-muted">{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}

// ----------------------------------------------------------------------------- custom backend

function BackendGuide({ videoId }: { videoId: string }) {
  return (
    <div className="grid gap-6">
      <p className="text-sm text-text-muted">
        Each page view gets its own one-time password (OTP). Your server asks for it with an API key
        from the Developers page, then puts it in the player address. OTPs expire quickly and stop
        working if copied to another browser, so a shared embed code is useless.
      </p>
      <Step n={1} title="Request an OTP from your server">
        <CodeBlock samples={otpRequestSamples(videoId)} storageKey="vs-embed-language" />
        <details className="rounded-xl border border-border p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-text">Request options</summary>
          <div className="pt-3">
            <Reference rows={OTP_OPTIONS} />
          </div>
        </details>
      </Step>
      <Step n={2} title="Put the player on the page">
        <CodeBlock
          title="HTML"
          samples={[{ label: 'HTML', language: 'html', code: iframeCode(TEMPLATE_SRC) }]}
        />
        <p className="text-sm text-text-muted">
          Replace <code>{'{{otp}}'}</code> and <code>{'{{playbackInfo}}'}</code> with the values
          from step 1. Add any of these to the address to change how the player behaves:
        </p>
        <Reference rows={PLAYER_PARAMS} />
      </Step>
      <Step n={3} title="Control it from your page (optional)">
        <CodeBlock
          title="player.js"
          samples={[{ label: 'HTML', language: 'html', code: playerJsCode() }]}
        />
      </Step>
    </div>
  );
}

// ----------------------------------------------------------------------------- quick embed

const splitList = (text: string, upper = false) =>
  text
    .split(/[\s,]+/)
    .map((s) => (upper ? s.trim().toUpperCase() : s.trim()))
    .filter(Boolean);

interface QuickForm {
  label: string;
  days: string;
  domains: string;
  allow: string;
  block: string;
  ips: string;
  except: string;
  player: string;
  template: string;
}

const EMPTY_FORM: QuickForm = {
  label: '',
  days: '7',
  domains: '',
  allow: '',
  block: '',
  ips: '',
  except: '',
  player: '',
  template: '',
};

function CreatedEmbed({
  created,
  onClose,
}: {
  created: CreatedQuickEmbed | null;
  onClose: () => void;
}) {
  const code = created ? iframeCode(playerSrc(created.otp, created.playback_info)) : '';
  return (
    <Dialog
      open={!!created}
      onClose={onClose}
      title="Your embed code"
      description="Copy it now. For security, the link inside it is only shown once; if you lose it, revoke it and make a new one."
      maxWidth="md"
      actions={<Button onClick={onClose}>I’ve copied it</Button>}
    >
      <CodeBlock title="HTML" samples={[{ label: 'HTML', language: 'html', code }]} />
    </Dialog>
  );
}

function QuickEmbedTab({ videoId, canEdit }: { videoId: string; canEdit: boolean }) {
  const toast = useToast();
  const [form, setForm] = useState<QuickForm>(EMPTY_FORM);
  const [layers, setLayers] = useState<WatermarkLayer[]>([]);
  const [created, setCreated] = useState<CreatedQuickEmbed | null>(null);
  const [revoking, setRevoking] = useState<QuickEmbed | null>(null);
  const profiles = usePlayerProfiles();
  const templates = useWatermarkTemplates();
  const embeds = useQuickEmbeds(videoId);
  const create = useCreateQuickEmbed(videoId);
  const revoke = useRevokeQuickEmbed(videoId);

  const set = (changes: Partial<QuickForm>) => setForm((f) => ({ ...f, ...changes }));
  const days = Number(form.days);
  const daysOk = Number.isInteger(days) && days >= 1 && days <= 365;
  const template = templates.data?.find((t) => String(t.id) === form.template);
  const previewLayers = useMemo(
    () => sampleLayers(template ? template.layers : layers),
    [template, layers],
  );
  const profile = profiles.data?.find((p) => String(p.id) === form.player);
  const previewTheme = useMemo(
    () => profile?.theme ?? profiles.data?.find((p) => p.is_default)?.theme,
    [profile, profiles.data],
  );

  const submit = () => {
    const ipGeo: IpGeo = {};
    if (form.allow.trim()) ipGeo.allow = splitList(form.allow, true);
    if (form.block.trim()) ipGeo.block = splitList(form.block, true);
    if (form.ips.trim()) ipGeo.ips = splitList(form.ips);
    if (form.except.trim()) ipGeo.except = splitList(form.except);
    create.mutate(
      {
        label: form.label.trim(),
        days,
        domains: form.domains.trim(),
        ip_geo: ipGeo,
        player: form.player ? Number(form.player) : null,
        ...(template
          ? { watermark_template_id: template.id }
          : { watermark: layers, watermark_template_id: null }),
      },
      {
        onSuccess: (result) => {
          setCreated(result);
          setForm(EMPTY_FORM);
          setLayers([]);
        },
      },
    );
  };

  const columns: Column<QuickEmbed>[] = [
    {
      key: 'label',
      header: 'Link',
      render: (e) => (
        <span className="grid">
          <span className="font-medium text-text">{e.label || 'Untitled link'}</span>
          <span className="text-xs text-text-muted">
            {e.created_by ? `${e.created_by} · ` : ''}
            {formatDate(e.created_at)}
          </span>
        </span>
      ),
    },
    {
      key: 'rules',
      header: 'Rules',
      render: (e) => {
        const geo = e.ip_geo as IpGeo;
        const parts = [
          e.domains.length ? e.domains.join(', ') : 'Any website',
          geo.allow?.length ? `Only ${geo.allow.join(', ')}` : '',
          geo.block?.length ? `Not ${geo.block.join(', ')}` : '',
          geo.ips?.length ? `${geo.ips.length} IP range${geo.ips.length > 1 ? 's' : ''}` : '',
          e.has_watermark ? 'Watermark' : '',
        ].filter(Boolean);
        return <span className="text-sm text-text-muted">{parts.join(' · ')}</span>;
      },
    },
    {
      key: 'expires',
      header: 'Expires',
      render: (e) => formatDate(e.expires_at),
    },
    {
      key: 'used',
      header: 'Last used',
      render: (e) => (e.last_used_at ? formatDate(e.last_used_at) : 'Never'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) =>
        e.revoked_at ? (
          <Badge tone="danger" label="Revoked" />
        ) : e.is_active ? (
          <Badge tone="success" label="Active" />
        ) : (
          <Badge tone="neutral" label="Expired" />
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (e) =>
        canEdit && e.is_active ? (
          <Button
            size="sm"
            variant="ghost"
            startIcon={<LinkOffRounded />}
            onClick={() => setRevoking(e)}
            aria-label={`Revoke ${e.label || 'link'}`}
          >
            Revoke
          </Button>
        ) : null,
    },
  ];

  const error = create.error instanceof ApiError ? create.error.message : null;

  return (
    <div className="grid gap-6">
      <p className="text-sm text-text-muted">
        A Quick embed is a ready-made embed code with a long-lived OTP, for pages where you can’t
        run server code (a page builder, an LMS lesson, a newsletter landing page). Anyone with the
        code can play the video until it expires, so limit it to your domains.
      </p>
      {canEdit ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (daysOk) submit();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <TextField
                label="Label"
                placeholder="Course page, March cohort"
                value={form.label}
                onChange={(e) => set({ label: e.target.value.slice(0, 80) })}
              />
              <TextField
                label="Valid for (days)"
                type="number"
                value={form.days}
                onChange={(e) => set({ days: e.target.value })}
                error={!daysOk}
                helperText={daysOk ? 'Up to 365' : 'Between 1 and 365'}
                slotProps={{ htmlInput: { min: 1, max: 365 } }}
              />
            </div>
            <TextField
              label="Allowed websites"
              placeholder="example.com, *.example.org"
              value={form.domains}
              onChange={(e) => set({ domains: e.target.value })}
              helperText="Empty plays anywhere. example.com includes www; *.example.com means its subdomains."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Only in these countries"
                placeholder="IN, US"
                value={form.allow}
                onChange={(e) => set({ allow: e.target.value })}
                helperText="Two-letter codes"
              />
              <TextField
                label="Not in these countries"
                placeholder="FR"
                value={form.block}
                onChange={(e) => set({ block: e.target.value })}
                helperText="Two-letter codes"
              />
              <TextField
                label="Only from these IPs"
                placeholder="203.0.113.0/24"
                value={form.ips}
                onChange={(e) => set({ ips: e.target.value })}
                helperText="Addresses or ranges, e.g. your office"
              />
              <TextField
                label="Skip country rules for"
                placeholder="198.51.100.7"
                value={form.except}
                onChange={(e) => set({ except: e.target.value })}
                helperText="Addresses that always pass the country check"
              />
            </div>
            <TextField
              select
              label="Player"
              value={form.player}
              onChange={(e) => set({ player: e.target.value })}
            >
              <MenuItem value="">Default player</MenuItem>
              {(profiles.data ?? []).map((p) => (
                <MenuItem key={p.id} value={String(p.id)}>
                  {p.name}
                  {p.is_default ? ' (default)' : ''}
                </MenuItem>
              ))}
            </TextField>
            <Card padding="md">
              <CardHeader
                title="Watermark"
                description="Quick embeds have no viewer details, so {name} and {email} stay empty; {ip} and {date} work."
              />
              <div className="grid gap-4 pt-3">
                <TextField
                  select
                  size="small"
                  label="Use a saved template"
                  value={form.template}
                  onChange={(e) => set({ template: e.target.value })}
                >
                  <MenuItem value="">No, set layers here</MenuItem>
                  {(templates.data ?? []).map((t) => (
                    <MenuItem key={t.id} value={String(t.id)}>
                      {t.name}
                    </MenuItem>
                  ))}
                </TextField>
                {template ? null : <WatermarkBuilder value={layers} onChange={setLayers} />}
              </div>
            </Card>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <div>
              <Button type="submit" disabled={!daysOk} loading={create.isPending}>
                Create embed code
              </Button>
            </div>
          </form>
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-semibold text-text">Preview</h3>
            <PlayerPreview theme={previewTheme} watermark={previewLayers} />
            <p className="text-xs text-text-muted">
              Sample viewer details stand in for the variables.
            </p>
          </div>
        </div>
      ) : (
        <Alert severity="info">Your role can view links but not create them.</Alert>
      )}
      <Card padding="none">
        <div className="p-4">
          <CardHeader title="Links for this video" />
        </div>
        <DataTable
          caption="Quick embed links"
          columns={columns}
          rows={embeds.data}
          getRowId={(e) => String(e.id)}
          loading={embeds.isPending}
          error={embeds.isError}
          onRetry={() => void embeds.refetch()}
          empty={{
            title: 'No Quick embed links yet',
            description: 'Links you create appear here.',
          }}
        />
      </Card>
      <CreatedEmbed created={created} onClose={() => setCreated(null)} />
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        maxWidth="xs"
        title="Revoke this link?"
        description="Pages using this embed code stop playing the video straight away."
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
                  onSuccess: () => toast.success('Link revoked.'),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setRevoking(null),
                })
              }
            >
              Revoke
            </Button>
          </>
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- guides

function WordPressGuide({ videoId }: { videoId: string }) {
  return (
    <div className="grid gap-6">
      <p className="text-sm text-text-muted">
        Two ways, depending on whether visitors log in to your site.
      </p>
      <Step n={1} title="Members-only content: a shortcode that asks for an OTP">
        <p className="text-sm text-text-muted">
          Add this to your theme’s <code>functions.php</code> (or a small plugin), define{' '}
          <code>API_SECRET</code> in <code>wp-config.php</code>, then put{' '}
          <code>[secure_video]</code> in any post. Each logged-in viewer gets their own OTP with
          their name and email in the watermark.
        </p>
        <CodeBlock samples={[{ label: 'PHP', language: 'php', code: wordpressCode(videoId) }]} />
      </Step>
      <Step n={2} title="Public pages: paste a Quick embed">
        <p className="text-sm text-text-muted">
          Create a Quick embed limited to your domain and paste its code into a Custom HTML block.
        </p>
      </Step>
    </div>
  );
}

function MoodleGuide({ videoId }: { videoId: string }) {
  return (
    <div className="grid gap-6">
      <Step n={1} title="Quickest: a Quick embed in a Page or Label">
        <p className="text-sm text-text-muted">
          Create a Quick embed limited to your Moodle domain. In Moodle, add a Page (or Label),
          switch the editor to HTML source, and paste the code. Every student shares the same link,
          so keep its validity to the length of the course.
        </p>
      </Step>
      <Step n={2} title="Per student: request OTPs from a local plugin">
        <p className="text-sm text-text-muted">
          A small Moodle filter or activity plugin can call the OTP API for the logged-in student
          (use <code>$USER-&gt;id</code>, <code>fullname($USER)</code> and{' '}
          <code>$USER-&gt;email</code> as userId, name and email) and print the iframe. The PHP
          sample from Custom backend works as is.
        </p>
        <CodeBlock samples={otpRequestSamples(videoId).filter((s) => s.label === 'PHP')} />
      </Step>
    </div>
  );
}

function ReactGuide({ videoId }: { videoId: string }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-text-muted">
        Fetch the OTP from your own backend (never call the OTP API from the browser, it needs your
        secret), then render the player. The component below also hooks up player.js events.
      </p>
      <CodeBlock samples={[{ label: 'TSX', language: 'tsx', code: reactCode(videoId) }]} />
    </div>
  );
}

function AppsGuide() {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-text-muted">
        Native Android and iOS SDKs are on the roadmap. Until then, load the player in a WebView:
        your app asks your server for an OTP (with the signed-in user’s details), then opens the
        player address. Keep the API secret on your server, never in the app.
      </p>
      <CodeBlock
        samples={[{ label: 'Kotlin / Swift', language: 'kotlin', code: appWebViewCode() }]}
      />
    </div>
  );
}

function OthersGuide() {
  return (
    <div className="grid gap-6">
      <p className="text-sm text-text-muted">
        Anything that can place an iframe can play the video: get an OTP from your server (see
        Custom backend) or use a Quick embed, then add the code below.
      </p>
      <CodeBlock
        title="HTML"
        samples={[{ label: 'HTML', language: 'html', code: iframeCode(TEMPLATE_SRC) }]}
      />
      <section className="grid gap-3">
        <h3 className="text-sm font-semibold text-text">player.js API</h3>
        <CodeBlock samples={[{ label: 'HTML', language: 'html', code: playerJsCode() }]} />
        <Reference
          rows={[
            { name: 'play(), pause()', text: 'Start or pause playback.' },
            { name: 'seek(seconds)', text: 'Jump to a time.' },
            { name: 'setSpeed(rate)', text: 'Change the speed, e.g. 1.5.' },
            { name: 'setQuality(height)', text: '720 for 720p, or "auto".' },
            { name: 'getCurrentTime()', text: 'Promise of the current time in seconds.' },
            { name: 'getDuration()', text: 'Promise of the length in seconds.' },
            {
              name: 'on(event, fn)',
              text: 'ready, play, pause, timeupdate, ended, error, qualitychange. Returns a function that stops listening.',
            },
          ]}
        />
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------- page

function VideoPreview({ videoId }: { videoId: string }) {
  const preview = usePreviewOtp(videoId);
  return (
    <Card padding="md">
      <CardHeader
        title="Try it"
        description="Plays this video with your default player, as viewers will see it."
      />
      <div className="pt-3">
        {preview.data ? (
          <PlayerPreview src={preview.data.player_url} title="Video preview" />
        ) : (
          <div className="grid gap-2">
            <Button
              variant="outline"
              startIcon={<PlayCircleOutlineRounded />}
              loading={preview.isPending}
              onClick={() => preview.mutate({})}
            >
              Play a preview
            </Button>
            {preview.error ? <Alert severity="error">{preview.error.message}</Alert> : null}
          </div>
        )}
      </div>
    </Card>
  );
}

export function EmbedPage() {
  const { id = '' } = useParams();
  const { data: me } = useMe();
  const { data: video, isPending, isError, refetch } = useVideo(id);
  const [target, setTarget] = useState<Target>('backend');
  const canEdit = can(me, 'edit_content');

  if (isPending) return <SkeletonText lines={8} />;
  if (isError || !video)
    return (
      <ErrorState
        title="We couldn’t open this video"
        description="It may have been deleted, or you may not have access."
        onRetry={() => void refetch()}
      />
    );

  return (
    <div className="grid gap-6">
      <div>
        <ButtonLink to="/videos" variant="ghost" size="sm" startIcon={<ArrowBackRounded />}>
          Videos
        </ButtonLink>
        <h1 className="mt-2 font-heading text-h2 text-text">Embed “{video.title}”</h1>
        <p className="mt-1 font-mono text-xs text-text-muted">{video.id}</p>
      </div>
      {video.status !== 'ready' ? (
        <Alert severity="warning">
          This video is still {video.status === 'failed' ? 'failing to process' : 'processing'}.
          Embed codes work once it is ready.
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card padding="md" className="min-w-0">
          <Tabs
            idPrefix="embed"
            aria-label="Where you’re embedding"
            value={target}
            onChange={setTarget}
            items={TARGETS}
          />
          <div className="pt-5">
            <TabPanel idPrefix="embed" value="wordpress" current={target}>
              <WordPressGuide videoId={video.id} />
            </TabPanel>
            <TabPanel idPrefix="embed" value="backend" current={target}>
              <BackendGuide videoId={video.id} />
            </TabPanel>
            <TabPanel idPrefix="embed" value="quick" current={target}>
              <QuickEmbedTab videoId={video.id} canEdit={canEdit} />
            </TabPanel>
            <TabPanel idPrefix="embed" value="apps" current={target}>
              <AppsGuide />
            </TabPanel>
            <TabPanel idPrefix="embed" value="moodle" current={target}>
              <MoodleGuide videoId={video.id} />
            </TabPanel>
            <TabPanel idPrefix="embed" value="react" current={target}>
              <ReactGuide videoId={video.id} />
            </TabPanel>
            <TabPanel idPrefix="embed" value="others" current={target}>
              <OthersGuide />
            </TabPanel>
          </div>
        </Card>
        <div className="grid content-start gap-4">
          {video.status === 'ready' ? <VideoPreview videoId={video.id} /> : null}
        </div>
      </div>
    </div>
  );
}

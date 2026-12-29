/**
 * Video details drawer. Text fields save when they lose focus (with a "Saved" toast); destructive
 * actions (trash, delete forever, swap IDs) ask first.
 */
import AutorenewRounded from '@mui/icons-material/AutorenewRounded';
import ImageRounded from '@mui/icons-material/ImageRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import SwapHorizRounded from '@mui/icons-material/SwapHorizRounded';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import {
  Button,
  Card,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  formatBytes,
  SkeletonText,
  TabPanel,
  Tabs,
  useToast,
} from '@vaultstream/ui';
import { useRef, useState, type ReactNode } from 'react';

import type { Video, VideoDetail } from '../../lib/api';
import {
  formatDate,
  formatDuration,
  useFolders,
  usePosterFrame,
  usePosterUpload,
  usePreview,
  useRestoreVideo,
  useRetryVideo,
  useSwapIds,
  useTags,
  useTrashVideo,
  useUpdateVideo,
  useVideo,
  useVideoFiles,
  useVideos,
  type VideoChanges,
} from '../../lib/videos';
import { ChaptersTab } from './ChaptersTab';
import { EmbedTab } from './EmbedTab';
import { flattenFolders } from './library';
import { CopyId, Poster, StatusPill } from './parts';
import { SubtitlesTab } from './SubtitlesTab';

type Tab =
  'settings' | 'embed' | 'files' | 'swap' | 'subtitles' | 'chapters' | 'security' | 'analytics';

const LATER_TABS: { value: Tab; label: string; title: string; text: string }[] = [
  {
    value: 'security',
    label: 'Security',
    title: 'Per-video security is on the way',
    text: 'Domain, country and IP rules for this video alone.',
  },
  {
    value: 'analytics',
    label: 'Analytics',
    title: 'Per-video analytics are on the way',
    text: 'Views, watch time and drop-off for this video.',
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-text-muted">{label}</dt>
      <dd
        className="truncate text-sm text-text"
        title={typeof value === 'string' ? value : undefined}
      >
        {value || '—'}
      </dd>
    </div>
  );
}

// ----------------------------------------------------------------------------- settings

function useSave(id: string) {
  const toast = useToast();
  const update = useUpdateVideo(id);
  return (changes: VideoChanges) =>
    update.mutateAsync(changes).then(
      () => toast.saved(),
      (e: Error) => {
        toast.error(e.message);
        throw e;
      },
    );
}

function BlurField({
  label,
  value,
  onSave,
  multiline = false,
  required = false,
  disabled,
  maxLength,
}: {
  label: string;
  value: string;
  onSave: (v: string) => Promise<unknown>;
  multiline?: boolean;
  required?: boolean;
  disabled?: boolean;
  maxLength: number;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [error, setError] = useState<string | null>(null);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <TextField
      label={label}
      value={draft}
      disabled={disabled}
      multiline={multiline}
      minRows={multiline ? 3 : undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        setError(null);
      }}
      onBlur={() => {
        const next = draft.trim();
        if (next === value) return;
        if (required && !next) {
          setError(`${label} can’t be empty.`);
          setDraft(value);
          return;
        }
        onSave(next).catch(() => setDraft(value));
      }}
      error={!!error}
      helperText={error ?? undefined}
      slotProps={{ htmlInput: { maxLength } }}
    />
  );
}

function PosterSection({ video, canEdit }: { video: VideoDetail; canEdit: boolean }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = usePosterUpload(video.id);
  const frame = usePosterFrame(video.id);
  const duration = video.duration ?? 0;
  const [time, setTime] = useState(Math.round(duration * 0.1));
  const ready = video.status === 'ready';

  return (
    <Section title="Poster">
      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <Poster
          video={{ ...video, thumbnail_url: video.poster_url ?? video.thumbnail_url }}
          className="rounded-xl border border-border"
          showDuration={false}
        />
        <div className="grid content-start gap-3">
          <div>
            <Button
              size="sm"
              variant="outline"
              startIcon={<ImageRounded />}
              disabled={!canEdit}
              loading={upload.isPending}
              onClick={() => input.current?.click()}
            >
              Upload image
            </Button>
            <p className="mt-1 text-xs text-text-muted">
              JPEG or PNG, up to 5 MB, 16:9 works best.
            </p>
            <input
              ref={input}
              type="file"
              hidden
              accept="image/jpeg,image/png"
              data-testid="poster-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file)
                  upload.mutate(file, {
                    onSuccess: () => toast.success('Poster updated.'),
                    onError: (err) => toast.error(err.message),
                  });
              }}
            />
          </div>
          {ready && duration > 0 ? (
            <div className="grid gap-1">
              <span className="text-xs text-text-muted">
                Or pick a frame at {formatDuration(time) || '0:00'}
              </span>
              <div className="flex items-center gap-3">
                <Slider
                  size="small"
                  min={0}
                  max={Math.max(0, Math.floor(duration - 0.5))}
                  value={time}
                  onChange={(_e, v) => setTime(v as number)}
                  disabled={!canEdit}
                  aria-label="Frame time in seconds"
                  valueLabelDisplay="auto"
                  valueLabelFormat={(v) => formatDuration(v)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  className="shrink-0 whitespace-nowrap"
                  disabled={!canEdit}
                  loading={frame.isPending}
                  onClick={() =>
                    frame.mutate(time, {
                      onSuccess: () =>
                        toast.info('Grabbing that frame. The poster updates in a few seconds.'),
                      onError: (err) => toast.error(err.message),
                    })
                  }
                >
                  Use frame
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

function SettingsTab({
  video,
  canEdit,
  canDelete,
  onClose,
}: {
  video: VideoDetail;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSave(video.id);
  const { data: folders } = useFolders();
  const { data: tags } = useTags();
  const retry = useRetryVideo();
  const trash = useTrashVideo();
  const restore = useRestoreVideo();
  const [confirm, setConfirm] = useState<'trash' | 'purge' | null>(null);
  const deleted = !!video.deleted_at;
  // Until the folder list loads, offer the video's own folder so the select shows its value.
  const own = video.folder_path.at(-1);
  const folderOptions = flattenFolders(folders ?? []);
  if (own && !folderOptions.some((o) => o.folder.id === own.id))
    folderOptions.push({
      folder: { ...own, parent: null, video_count: 0, created_at: '' },
      depth: 0,
    });

  return (
    <div className="grid gap-6">
      <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border p-4 sm:grid-cols-3">
        <div className="col-span-2 min-w-0 sm:col-span-3">
          <dt className="text-[11px] uppercase tracking-wider text-text-muted">Video ID</dt>
          <dd>
            <CopyId id={video.id} />
          </dd>
        </div>
        <Fact
          label="Status"
          value={<StatusPill status={video.status} progress={video.progress} />}
        />
        <Fact label="Duration" value={formatDuration(video.duration)} />
        <Fact
          label="Resolution"
          value={video.width && video.height ? `${video.width}×${video.height}` : ''}
        />
        <Fact label="Protection" value={video.encryption} />
        <Fact label="Storage" value={formatBytes(video.storage_bytes)} />
        <Fact label="Uploaded" value={formatDate(video.uploaded_at ?? video.created_at)} />
      </dl>

      {video.status === 'failed' ? (
        <Alert
          severity="error"
          action={
            canEdit ? (
              <Button
                size="sm"
                variant="ghost"
                startIcon={<AutorenewRounded />}
                loading={retry.isPending}
                onClick={() =>
                  retry.mutate(video.id, {
                    onSuccess: () => toast.info('Processing again.'),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                Retry
              </Button>
            ) : undefined
          }
        >
          {video.error_message || 'Processing failed.'}
        </Alert>
      ) : null}

      <Section title="Details">
        <BlurField
          label="Title"
          required
          maxLength={200}
          value={video.title}
          disabled={!canEdit}
          onSave={(title) => save({ title })}
        />
        <BlurField
          label="Description"
          multiline
          maxLength={5000}
          value={video.description}
          disabled={!canEdit}
          onSave={(description) => save({ description })}
        />
        <TextField
          select
          label="Folder"
          value={video.folder ?? ''}
          disabled={!canEdit || deleted}
          onChange={(e) =>
            void save({ folder: e.target.value === '' ? null : Number(e.target.value) }).catch(
              () => undefined,
            )
          }
        >
          <MenuItem value="">Not in a folder</MenuItem>
          {folderOptions.map(({ folder, depth }) => (
            <MenuItem key={folder.id} value={folder.id} sx={{ pl: 2 + depth * 1.5 }}>
              {folder.name}
            </MenuItem>
          ))}
        </TextField>
        <Autocomplete
          multiple
          freeSolo
          disabled={!canEdit}
          options={(tags ?? []).map((t) => t.name)}
          value={video.tags}
          onChange={(_e, next) => {
            const clean = [...new Set(next.map((t) => t.trim()).filter(Boolean))];
            if (clean.length > 20) {
              toast.error('Up to 20 tags per video.');
              return;
            }
            void save({ tags: clean }).catch(() => undefined);
          }}
          renderValue={(value, getItemProps) =>
            value.map((option, index) => {
              const { key, ...itemProps } = getItemProps({ index });
              return <Chip key={key} size="small" label={option} {...itemProps} />;
            })
          }
          renderInput={(params) => (
            <TextField
              {...params}
              label="Tags"
              placeholder={video.tags.length ? '' : 'Type a tag and press Enter'}
            />
          )}
        />
      </Section>

      {!deleted ? <PosterSection video={video} canEdit={canEdit} /> : null}

      {canDelete ? (
        <Section title="Danger zone">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 p-4">
            {deleted ? (
              <>
                <p className="text-sm text-text-muted">
                  In trash. Deleted for good on {formatDate(video.purge_after)}.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    loading={restore.isPending}
                    onClick={() =>
                      restore.mutate(video.id, {
                        onSuccess: () => toast.success('Video restored.'),
                        onError: (e) => toast.error(e.message),
                      })
                    }
                  >
                    Restore
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => setConfirm('purge')}>
                    Delete forever
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-text-muted">
                  Embeds stop playing at once. You can restore it from Trash for 7 days.
                </p>
                <Button size="sm" variant="destructive" onClick={() => setConfirm('trash')}>
                  Move to trash
                </Button>
              </>
            )}
          </div>
        </Section>
      ) : null}

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        maxWidth="xs"
        title={confirm === 'purge' ? 'Delete forever?' : 'Move to trash?'}
        description={
          confirm === 'purge'
            ? `“${video.title}” and all its files are deleted now. This can’t be undone.`
            : `“${video.title}” stops playing everywhere it is embedded.`
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={trash.isPending}
              onClick={() =>
                trash.mutate(
                  { id: video.id, permanent: confirm === 'purge' },
                  {
                    onSuccess: () => {
                      toast.success(confirm === 'purge' ? 'Video deleted.' : 'Moved to trash.');
                      setConfirm(null);
                      onClose();
                    },
                    onError: (e) => {
                      toast.error(e.message);
                      setConfirm(null);
                    },
                  },
                )
              }
            >
              {confirm === 'purge' ? 'Delete forever' : 'Move to trash'}
            </Button>
          </>
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- files

function FilesTab({ video }: { video: VideoDetail }) {
  const { data, isPending, isError, refetch } = useVideoFiles(video.id);
  if (isPending) return <SkeletonText lines={6} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  return (
    <div className="grid gap-6">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-text">Storage</h3>
        <span className="text-sm text-text">{formatBytes(data.total_bytes)} in total</span>
      </div>
      <Section title="Original upload">
        {data.original ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
            <span className="min-w-0 truncate">{data.original.name}</span>
            <span className="shrink-0 text-text-muted">
              {formatBytes(data.original.size_bytes)}
            </span>
          </div>
        ) : (
          <p className="text-sm text-text-muted">The original file has not arrived yet.</p>
        )}
      </Section>
      {data.packages.length === 0 ? (
        <p className="text-sm text-text-muted">
          Encrypted renditions appear here when processing finishes.
        </p>
      ) : (
        data.packages.map((pkg) => (
          <Section
            key={pkg.package}
            title={`${pkg.display_name} · ${formatBytes(pkg.total_bytes)}`}
          >
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Rendition</th>
                    <th className="px-3 py-2 font-semibold">Bitrate</th>
                    <th className="px-3 py-2 font-semibold">Codecs</th>
                    <th className="px-3 py-2 text-right font-semibold">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {pkg.renditions.map((r, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="px-3 py-2">
                        {r.kind === 'audio' ? 'Audio' : `${r.height}p (${r.width}×${r.height})`}
                      </td>
                      <td className="px-3 py-2">
                        {r.bitrate >= 1e6
                          ? `${(r.bitrate / 1e6).toFixed(1)} Mbps`
                          : `${Math.round(r.bitrate / 1e3)} kbps`}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{r.codecs}</td>
                      <td className="px-3 py-2 text-right">{formatBytes(r.size_bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        ))
      )}
      <Section title="Images">
        <p className="text-sm text-text-muted">
          {data.posters.length} poster size{data.posters.length === 1 ? '' : 's'} and{' '}
          {data.sprites.length} seek-preview file{data.sprites.length === 1 ? '' : 's'}.
        </p>
      </Section>
      <Alert severity="info">
        {data.download_enabled
          ? 'Viewers can download this video for offline playback.'
          : 'Downloads are off. Files are only ever streamed, encrypted, to the player.'}
      </Alert>
    </div>
  );
}

// ----------------------------------------------------------------------------- swap IDs

function SwapTab({
  video,
  canEdit,
  onSwapped,
}: {
  video: VideoDetail;
  canEdit: boolean;
  onSwapped: (newId: string) => void;
}) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [other, setOther] = useState<Video | null>(null);
  const [confirming, setConfirming] = useState(false);
  const swap = useSwapIds();
  const { data, isFetching } = useVideos({ q: query || undefined, limit: 10, sort: 'newest' });
  const options = (data?.results ?? []).filter((v) => v.id !== video.id);

  return (
    <div className="grid gap-4">
      <p className="text-sm text-text-muted">
        Replace a video everywhere it is embedded without touching the embeds: upload the new cut,
        then swap IDs with the old one. Each video keeps its title, files and settings; only the IDs
        trade places.
      </p>
      <Autocomplete
        disabled={!canEdit}
        options={options}
        loading={isFetching}
        value={other}
        onChange={(_e, v) => setOther(v)}
        inputValue={query}
        onInputChange={(_e, v) => setQuery(v)}
        filterOptions={(x) => x}
        getOptionLabel={(v) => v.title}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        renderOption={(props, v) => {
          const { key, ...rest } = props;
          return (
            <li key={key} {...rest}>
              <span className="min-w-0">
                <span className="block truncate">{v.title}</span>
                <span className="block font-mono text-[11px] text-text-muted">{v.id}</span>
              </span>
            </li>
          );
        }}
        renderInput={(params) => <TextField {...params} label="Swap with" />}
      />
      <div>
        <Button
          startIcon={<SwapHorizRounded />}
          disabled={!other || !canEdit}
          onClick={() => setConfirming(true)}
        >
          Swap IDs
        </Button>
      </div>
      <Dialog
        open={confirming && !!other}
        onClose={() => setConfirming(false)}
        maxWidth="xs"
        title="Swap video IDs?"
        description={
          other
            ? `Embeds of ${video.id} will play “${other.title}”, and embeds of ${other.id} will play “${video.title}”.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              loading={swap.isPending}
              onClick={() =>
                other &&
                swap.mutate(
                  { a: video.id, b: other.id },
                  {
                    onSuccess: () => {
                      toast.success('IDs swapped.');
                      setConfirming(false);
                      setOther(null);
                      // This video now answers to the other ID.
                      onSwapped(other.id);
                    },
                    onError: (e) => {
                      toast.error(e.message);
                      setConfirming(false);
                    },
                  },
                )
              }
            >
              Swap IDs
            </Button>
          </>
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- drawer

function PreviewButton({ video }: { video: VideoDetail }) {
  const toast = useToast();
  const preview = usePreview();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <>
      <Button
        size="sm"
        startIcon={<PlayArrowRounded />}
        loading={preview.isPending}
        onClick={() =>
          preview.mutate(video.id, {
            onSuccess: (link) => setUrl(link.player_url),
            onError: (e) => toast.error(e.message),
          })
        }
      >
        Preview
      </Button>
      <Dialog open={!!url} onClose={() => setUrl(null)} title={video.title}>
        {url ? (
          <iframe
            src={url}
            title={`Preview of ${video.title}`}
            allow="autoplay; fullscreen; encrypted-media"
            className="aspect-video w-full rounded-xl border-0 bg-black"
          />
        ) : null}
      </Dialog>
    </>
  );
}

export function VideoDrawer({
  videoId,
  canEdit,
  canDelete,
  onClose,
  onNavigate,
}: {
  videoId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onNavigate: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('settings');
  const { data: video, isPending, isError, refetch } = useVideo(videoId);

  let body: ReactNode;
  if (!videoId) body = null;
  else if (isPending) body = <SkeletonText lines={8} />;
  else if (isError || !video)
    body = (
      <ErrorState
        title="We couldn’t open this video"
        description="It may have been deleted, or you may not have access."
        onRetry={() => void refetch()}
      />
    );
  else
    body = (
      <>
        {video.status === 'ready' && !video.deleted_at ? (
          <div className="pb-4">
            <PreviewButton video={video} />
          </div>
        ) : null}
        <Tabs
          idPrefix="video"
          aria-label="Video sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'settings', label: 'Settings' },
            { value: 'embed', label: 'Embed' },
            { value: 'subtitles', label: 'Subtitles' },
            { value: 'chapters', label: 'Chapters' },
            { value: 'files', label: 'Files' },
            { value: 'swap', label: 'Swap IDs' },
            ...LATER_TABS.map((t) => ({ value: t.value, label: t.label })),
          ]}
        />
        <div className="pt-5">
          <TabPanel idPrefix="video" value="settings" current={tab}>
            <SettingsTab video={video} canEdit={canEdit} canDelete={canDelete} onClose={onClose} />
          </TabPanel>
          <TabPanel idPrefix="video" value="embed" current={tab}>
            {/* Keyed so a code made for one video never shows on another. */}
            <EmbedTab key={video.id} video={video} canEdit={canEdit} />
          </TabPanel>
          <TabPanel idPrefix="video" value="subtitles" current={tab}>
            <SubtitlesTab key={video.id} video={video} canEdit={canEdit && !video.deleted_at} />
          </TabPanel>
          <TabPanel idPrefix="video" value="chapters" current={tab}>
            <ChaptersTab key={video.id} video={video} canEdit={canEdit && !video.deleted_at} />
          </TabPanel>
          <TabPanel idPrefix="video" value="files" current={tab}>
            <FilesTab video={video} />
          </TabPanel>
          <TabPanel idPrefix="video" value="swap" current={tab}>
            <SwapTab video={video} canEdit={canEdit && !video.deleted_at} onSwapped={onNavigate} />
          </TabPanel>
          {LATER_TABS.map((t) => (
            <TabPanel key={t.value} idPrefix="video" value={t.value} current={tab}>
              <Card padding="md">
                <EmptyState compact title={t.title} description={t.text} />
              </Card>
            </TabPanel>
          ))}
        </div>
      </>
    );

  return (
    <Drawer
      open={!!videoId}
      onClose={onClose}
      width={640}
      title={video?.title ?? 'Video'}
      description={video?.deleted_at ? 'In trash' : undefined}
    >
      {body}
    </Drawer>
  );
}

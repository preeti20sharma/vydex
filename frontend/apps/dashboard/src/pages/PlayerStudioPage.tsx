/**
 * Player studio: player profiles (look, controls, captions, behaviour) and watermark templates,
 * each with a live preview of the real player in demo mode.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import StarRounded from '@mui/icons-material/StarRounded';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import {
  DEFAULT_THEME,
  SPEEDS,
  type PlayerTheme,
  type WatermarkLayer,
} from '@vaultstream/player-sdk';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  SkeletonText,
  SliderNumberInput,
  TabPanel,
  Tabs,
  useToast,
} from '@vaultstream/ui';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { PageHeader } from '../components/PageHeader';
import { PlayerPreview } from '../components/PlayerPreview';
import { WatermarkBuilder } from '../components/WatermarkBuilder';
import { can } from '../lib/permissions';
import {
  useDeleteProfile,
  useDeleteTemplate,
  usePlayerProfiles,
  useSaveProfile,
  useSaveTemplate,
  useWatermarkTemplates,
  type PlayerProfile,
  type WatermarkTemplate,
} from '../lib/playback';
import { useMe } from '../lib/queries';
import { sampleLayers } from '../lib/watermark';

type StudioTab = 'profiles' | 'watermarks';
type BoolKey = {
  [K in keyof PlayerTheme]: PlayerTheme[K] extends boolean ? K : never;
}[keyof PlayerTheme];

const CONTROL_TOGGLES: { key: BoolKey; label: string }[] = [
  { key: 'progressBar', label: 'Progress bar' },
  { key: 'timeText', label: 'Time' },
  { key: 'skipButtons', label: 'Skip back / forward' },
  { key: 'volumeControl', label: 'Volume' },
  { key: 'speedControl', label: 'Speed' },
  { key: 'qualityControl', label: 'Quality' },
  { key: 'captionsControl', label: 'Captions' },
  { key: 'chapters', label: 'Chapters' },
  { key: 'settingsMenu', label: 'Group speed, quality and captions in one menu' },
  { key: 'pictureInPicture', label: 'Picture in picture' },
  { key: 'airplay', label: 'AirPlay' },
  { key: 'fullscreen', label: 'Fullscreen' },
  { key: 'keyboardShortcuts', label: 'Keyboard shortcuts' },
  { key: 'lockControls', label: 'Lock screen button (mobile apps)' },
];

const QUALITY_HEIGHTS = ['2160', '1440', '1080', '720', '480', '360', '240'];

/** Only the options that differ from the defaults are stored on the profile. */
function changedOptions(theme: PlayerTheme): Partial<PlayerTheme> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_THEME) as (keyof PlayerTheme)[]) {
    if (JSON.stringify(theme[key]) !== JSON.stringify(DEFAULT_THEME[key])) out[key] = theme[key];
  }
  return out as Partial<PlayerTheme>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {children}
    </section>
  );
}

function ColorField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={`${label} picker`}
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent"
      />
      <TextField
        size="small"
        label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        error={!/^#[0-9a-f]{6}$/i.test(value)}
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- profile editor

function ProfileEditor({
  profile,
  canEdit,
  onDeleted,
}: {
  profile: PlayerProfile;
  canEdit: boolean;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const save = useSaveProfile();
  const remove = useDeleteProfile();
  const [name, setName] = useState(profile.name);
  const [theme, setTheme] = useState<PlayerTheme>(profile.theme);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setName(profile.name);
    setTheme(profile.theme);
  }, [profile]);

  const set = <K extends keyof PlayerTheme>(key: K, value: PlayerTheme[K]) =>
    setTheme((t) => ({ ...t, [key]: value }));
  const dirty = name !== profile.name || JSON.stringify(theme) !== JSON.stringify(profile.theme);
  const qualityText = Object.entries(theme.qualityLabels)
    .map(([h, l]) => `${h}=${l}`)
    .join(', ');
  const [qualityDraft, setQualityDraft] = useState(qualityText);
  useEffect(() => setQualityDraft(qualityText), [qualityText]);

  const onSave = () =>
    save.mutate(
      { id: profile.id, name: name.trim() || profile.name, options: changedOptions(theme) },
      { onSuccess: () => toast.saved(), onError: (e) => toast.error(e.message) },
    );

  const d = !canEdit;
  return (
    <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <div className="grid content-start gap-6">
        <div className="flex flex-wrap items-center gap-2">
          <TextField
            size="small"
            label="Profile name"
            value={name}
            disabled={d}
            onChange={(e) => setName(e.target.value.slice(0, 80))}
          />
          {profile.is_default ? (
            <Badge tone="primary" label="Default" />
          ) : canEdit ? (
            <Button
              size="sm"
              variant="outline"
              startIcon={<StarRounded />}
              loading={save.isPending && save.variables?.is_default === true}
              onClick={() =>
                save.mutate(
                  { id: profile.id, is_default: true },
                  {
                    onSuccess: () => toast.success(`“${profile.name}” is now the default.`),
                    onError: (e) => toast.error(e.message),
                  },
                )
              }
            >
              Make default
            </Button>
          ) : null}
          <span className="text-xs text-text-muted">
            Id {profile.id} · use &amp;player={profile.id}
          </span>
        </div>

        <Group title="Look">
          <div className="grid gap-3 sm:grid-cols-2">
            <ColorField
              label="Main color"
              value={theme.primaryColor}
              disabled={d}
              onChange={(v) => set('primaryColor', v)}
            />
            <TextField
              select
              size="small"
              label="Play button"
              value={theme.playButtonShape}
              disabled={d}
              onChange={(e) =>
                set('playButtonShape', e.target.value as PlayerTheme['playButtonShape'])
              }
            >
              <MenuItem value="circle">Circle</MenuItem>
              <MenuItem value="rounded">Rounded square</MenuItem>
              <MenuItem value="square">Square</MenuItem>
            </TextField>
            <TextField
              size="small"
              label="Logo image (https)"
              value={theme.logoUrl}
              disabled={d}
              onChange={(e) => set('logoUrl', e.target.value.trim())}
              error={!!theme.logoUrl && !theme.logoUrl.startsWith('https://')}
            />
            <TextField
              size="small"
              label="Logo links to (https)"
              value={theme.logoLink}
              disabled={d}
              onChange={(e) => set('logoLink', e.target.value.trim())}
              error={!!theme.logoLink && !theme.logoLink.startsWith('https://')}
            />
            <TextField
              select
              size="small"
              label="Logo position"
              value={theme.logoPosition}
              disabled={d}
              onChange={(e) => set('logoPosition', e.target.value as PlayerTheme['logoPosition'])}
            >
              <MenuItem value="top-left">Top left</MenuItem>
              <MenuItem value="top-right">Top right</MenuItem>
              <MenuItem value="bottom-left">Bottom left</MenuItem>
              <MenuItem value="bottom-right">Bottom right</MenuItem>
            </TextField>
          </div>
        </Group>

        <Group title="Controls">
          <div className="grid gap-x-4 sm:grid-cols-2">
            {CONTROL_TOGGLES.map((t) => (
              <FormControlLabel
                key={t.key}
                label={t.label}
                disabled={d}
                control={
                  <Switch checked={theme[t.key]} onChange={(e) => set(t.key, e.target.checked)} />
                }
              />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SliderNumberInput
              label="Skip by"
              unit="s"
              min={1}
              max={120}
              value={theme.skipSeconds}
              onChange={(v) => set('skipSeconds', v)}
            />
            <TextField
              select
              size="small"
              label="Video length shown"
              value={theme.durationPosition}
              disabled={d}
              onChange={(e) =>
                set('durationPosition', e.target.value as PlayerTheme['durationPosition'])
              }
            >
              <MenuItem value="left">Next to the play button</MenuItem>
              <MenuItem value="right">Before the settings</MenuItem>
            </TextField>
          </div>
          <div className="grid gap-2">
            <span className="text-xs text-text-muted">Speeds offered (1× is always included)</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Speeds offered">
              {SPEEDS.map((s) => {
                const on = theme.speeds.includes(s);
                return (
                  <Chip
                    key={s}
                    label={`${s}×`}
                    color={on ? 'primary' : 'default'}
                    variant={on ? 'filled' : 'outlined'}
                    disabled={d || s === 1}
                    aria-pressed={on}
                    onClick={() =>
                      set(
                        'speeds',
                        on
                          ? theme.speeds.filter((x) => x !== s)
                          : [...theme.speeds, s].sort((a, b) => a - b),
                      )
                    }
                  />
                );
              })}
            </div>
          </div>
          <TextField
            size="small"
            label="Quality names (optional)"
            placeholder="1080=Full HD, 720=HD"
            value={qualityDraft}
            disabled={d}
            onChange={(e) => setQualityDraft(e.target.value)}
            onBlur={() => {
              const labels: Record<string, string> = {};
              for (const part of qualityDraft.split(',')) {
                const [h, ...rest] = part.split('=');
                const height = h?.trim() ?? '';
                const label = rest.join('=').trim().slice(0, 20);
                if (QUALITY_HEIGHTS.includes(height) && label) labels[height] = label;
              }
              set('qualityLabels', labels);
            }}
            helperText="Height=name pairs, for 2160 down to 240."
          />
        </Group>

        <Group title="Captions">
          <div className="grid gap-3 sm:grid-cols-2">
            <ColorField
              label="Text color"
              value={theme.captionColor}
              disabled={d}
              onChange={(v) => set('captionColor', v)}
            />
            <ColorField
              label="Background"
              value={theme.captionBackground}
              disabled={d}
              onChange={(v) => set('captionBackground', v)}
            />
            <SliderNumberInput
              label="Background opacity"
              min={0}
              max={1}
              step={0.05}
              value={theme.captionBackgroundOpacity}
              onChange={(v) => set('captionBackgroundOpacity', v)}
            />
            <TextField
              select
              size="small"
              label="Text size"
              value={theme.captionSize}
              disabled={d}
              onChange={(e) => set('captionSize', e.target.value as PlayerTheme['captionSize'])}
            >
              <MenuItem value="small">Small</MenuItem>
              <MenuItem value="medium">Medium</MenuItem>
              <MenuItem value="large">Large</MenuItem>
            </TextField>
          </div>
          <FormControlLabel
            label="Let viewers search the captions"
            disabled={d}
            control={
              <Switch
                checked={theme.captionSearch}
                onChange={(e) => set('captionSearch', e.target.checked)}
              />
            }
          />
        </Group>

        <Group title="Behaviour">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              select
              size="small"
              label="Resume where the viewer left off"
              value={theme.autoResume}
              disabled={d}
              onChange={(e) => set('autoResume', e.target.value as PlayerTheme['autoResume'])}
            >
              <MenuItem value="off">Never</MenuItem>
              <MenuItem value="ask">Ask the viewer</MenuItem>
              <MenuItem value="auto">Always</MenuItem>
            </TextField>
            <FormControlLabel
              label="Offer replay at the end"
              disabled={d}
              control={
                <Switch
                  checked={theme.replayAtEnd}
                  onChange={(e) => set('replayAtEnd', e.target.checked)}
                />
              }
            />
          </div>
          <FormControlLabel
            label="End screen with a message and button"
            disabled={d}
            control={
              <Switch
                checked={theme.endScreen.enabled}
                onChange={(e) =>
                  set('endScreen', { ...theme.endScreen, enabled: e.target.checked })
                }
              />
            }
          />
          {theme.endScreen.enabled ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField
                size="small"
                label="Message"
                value={theme.endScreen.text}
                disabled={d}
                onChange={(e) =>
                  set('endScreen', { ...theme.endScreen, text: e.target.value.slice(0, 120) })
                }
              />
              <TextField
                size="small"
                label="Button text"
                value={theme.endScreen.buttonLabel}
                disabled={d}
                onChange={(e) =>
                  set('endScreen', { ...theme.endScreen, buttonLabel: e.target.value.slice(0, 40) })
                }
              />
              <TextField
                size="small"
                label="Button link (https)"
                value={theme.endScreen.buttonUrl}
                disabled={d}
                onChange={(e) =>
                  set('endScreen', { ...theme.endScreen, buttonUrl: e.target.value.trim() })
                }
                error={
                  !!theme.endScreen.buttonUrl && !theme.endScreen.buttonUrl.startsWith('https://')
                }
              />
            </div>
          ) : null}
        </Group>

        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={!dirty} loading={save.isPending} onClick={onSave}>
              Save profile
            </Button>
            <Button
              variant="ghost"
              disabled={!dirty}
              onClick={() => {
                setName(profile.name);
                setTheme(profile.theme);
              }}
            >
              Reset
            </Button>
            <Button
              variant="ghost"
              disabled={profile.is_default}
              onClick={() => setConfirmDelete(true)}
              className="ml-auto"
            >
              Delete profile
            </Button>
          </div>
        ) : null}
      </div>
      <div className="grid content-start gap-2 2xl:sticky 2xl:top-4">
        <h3 className="text-sm font-semibold text-text">Preview</h3>
        <PlayerPreview theme={theme} />
        <p className="text-xs text-text-muted">Changes show here before you save them.</p>
      </div>
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        maxWidth="xs"
        title="Delete this profile?"
        description="Embeds that name it with &player= fall back to the default profile."
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(profile.id, {
                  onSuccess: () => {
                    toast.success('Profile deleted.');
                    onDeleted();
                  },
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setConfirmDelete(false),
                })
              }
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function NameDialog({
  open,
  title,
  label,
  loading,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  label: string;
  loading: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" title={title}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSubmit(name.trim());
          setName('');
        }}
      >
        <TextField
          autoFocus
          label={label}
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 80))}
        />
        <Button type="submit" disabled={!name.trim()} loading={loading}>
          Create
        </Button>
      </form>
    </Dialog>
  );
}

function ListButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
        active ? 'bg-primary-soft font-semibold text-primary' : 'text-text hover:bg-primary-soft'
      }`}
    >
      {children}
    </button>
  );
}

function ProfilesTab({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const { data, isPending, isError, refetch } = usePlayerProfiles();
  const save = useSaveProfile();
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  const current = data?.find((p) => p.id === selected) ?? data?.[0];
  if (isPending) return <SkeletonText lines={8} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Player profiles" className="grid content-start gap-1">
        {data.map((p) => (
          <ListButton key={p.id} active={p.id === current?.id} onClick={() => setSelected(p.id)}>
            <span className="truncate">{p.name}</span>
            {p.is_default ? <Badge tone="primary" label="Default" /> : null}
          </ListButton>
        ))}
        {canEdit ? (
          <Button
            size="sm"
            variant="ghost"
            startIcon={<AddRounded />}
            onClick={() => setCreating(true)}
          >
            New profile
          </Button>
        ) : null}
      </nav>
      {current ? (
        <ProfileEditor
          key={current.id}
          profile={current}
          canEdit={canEdit}
          onDeleted={() => setSelected(null)}
        />
      ) : (
        <EmptyState
          title="No player profiles yet"
          description="Players use the built-in look until you create one. The first profile becomes the default."
        />
      )}
      <NameDialog
        open={creating}
        title="New player profile"
        label="Name"
        loading={save.isPending}
        onClose={() => setCreating(false)}
        onSubmit={(name) =>
          save.mutate(
            { name, options: {} },
            {
              onSuccess: (p) => {
                setSelected(p.id);
                setCreating(false);
              },
              onError: (e) => toast.error(e.message),
            },
          )
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- watermarks

function TemplateEditor({
  template,
  canEdit,
  onDeleted,
}: {
  template: WatermarkTemplate;
  canEdit: boolean;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const save = useSaveTemplate();
  const remove = useDeleteTemplate();
  const [name, setName] = useState(template.name);
  const [layers, setLayers] = useState<WatermarkLayer[]>(template.layers);
  const preview = useMemo(() => sampleLayers(layers), [layers]);
  const dirty =
    name !== template.name || JSON.stringify(layers) !== JSON.stringify(template.layers);

  return (
    <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <div className="grid content-start gap-4">
        <TextField
          size="small"
          label="Template name"
          value={name}
          disabled={!canEdit}
          onChange={(e) => setName(e.target.value.slice(0, 80))}
        />
        <p className="text-xs text-text-muted">
          Use it from the OTP API with <code>watermarkTemplateId: {template.id}</code>.
        </p>
        <WatermarkBuilder value={layers} onChange={setLayers} disabled={!canEdit} />
        {save.error ? <Alert severity="error">{save.error.message}</Alert> : null}
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!dirty || layers.length === 0}
              loading={save.isPending}
              onClick={() =>
                save.mutate(
                  { id: template.id, name: name.trim() || template.name, layers },
                  { onSuccess: () => toast.saved() },
                )
              }
            >
              Save template
            </Button>
            <Button
              variant="ghost"
              className="ml-auto"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(template.id, {
                  onSuccess: () => {
                    toast.success('Template deleted.');
                    onDeleted();
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Delete template
            </Button>
          </div>
        ) : null}
      </div>
      <div className="grid content-start gap-2 2xl:sticky 2xl:top-4">
        <h3 className="text-sm font-semibold text-text">Preview</h3>
        <PlayerPreview watermark={preview} />
        <p className="text-xs text-text-muted">Sample viewer details stand in for the variables.</p>
      </div>
    </div>
  );
}

function WatermarksTab({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const { data, isPending, isError, refetch } = useWatermarkTemplates();
  const save = useSaveTemplate();
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const current = data?.find((t) => t.id === selected) ?? data?.[0];

  if (isPending) return <SkeletonText lines={8} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="Watermark templates" className="grid content-start gap-1">
        {data.map((t) => (
          <ListButton key={t.id} active={t.id === current?.id} onClick={() => setSelected(t.id)}>
            <span className="truncate">{t.name}</span>
          </ListButton>
        ))}
        {canEdit ? (
          <Button
            size="sm"
            variant="ghost"
            startIcon={<AddRounded />}
            onClick={() => setCreating(true)}
          >
            New template
          </Button>
        ) : null}
      </nav>
      {current ? (
        <TemplateEditor
          key={current.id}
          template={current}
          canEdit={canEdit}
          onDeleted={() => setSelected(null)}
        />
      ) : (
        <EmptyState
          title="No watermark templates yet"
          description="Save layers you use often, then reference them from the OTP API or Quick embeds."
        />
      )}
      <NameDialog
        open={creating}
        title="New watermark template"
        label="Name"
        loading={save.isPending}
        onClose={() => setCreating(false)}
        onSubmit={(name) =>
          save.mutate(
            {
              name,
              layers: [
                {
                  type: 'moving',
                  text: '{email}',
                  color: '#FFFFFF',
                  opacity: 0.6,
                  size: 16,
                  interval: 5000,
                  skip: 0,
                },
              ],
            },
            {
              onSuccess: (t) => {
                setSelected(t.id);
                setCreating(false);
              },
              onError: (e) => toast.error(e.message),
            },
          )
        }
      />
    </div>
  );
}

export function PlayerStudioPage() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<StudioTab>('profiles');
  return (
    <div>
      <PageHeader
        title="Player studio"
        lede="How the player looks and behaves, and the watermarks it stamps on each viewer’s video."
      />
      <Card padding="md">
        <Tabs
          idPrefix="studio"
          aria-label="Player studio sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'profiles', label: 'Player profiles' },
            { value: 'watermarks', label: 'Watermarks' },
          ]}
        />
        <div className="pt-5">
          <TabPanel idPrefix="studio" value="profiles" current={tab}>
            <ProfilesTab canEdit={can(me, 'manage_player')} />
          </TabPanel>
          <TabPanel idPrefix="studio" value="watermarks" current={tab}>
            <WatermarksTab canEdit={can(me, 'manage_security')} />
          </TabPanel>
        </div>
      </Card>
    </div>
  );
}

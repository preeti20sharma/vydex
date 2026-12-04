/**
 * Watch-time rules: per folder (a course), how long a userId may watch within a window. Viewers
 * over it are flagged, and optionally blocked. Gated by plan (Scale and up).
 */
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import EditRounded from '@mui/icons-material/EditRounded';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  ErrorState,
  Skeleton,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FolderSelect } from '../../components/FolderSelect';
import { GatedSample } from '../../components/GatedSample';
import {
  useDeleteWatchRule,
  useSaveWatchRule,
  useWatchRules,
  type WatchTimeRule,
} from '../../lib/analytics';
import { ApiError } from '../../lib/api';
import { formatNumber, formatWatchTime } from '../../lib/format';

interface RuleForm {
  name: string;
  folder: number | undefined;
  hours: string;
  windowDays: string;
  autoBlock: boolean;
  enabled: boolean;
}

const EMPTY: RuleForm = {
  name: '',
  folder: undefined,
  hours: '',
  windowDays: '180',
  autoBlock: false,
  enabled: true,
};

function toForm(rule: WatchTimeRule): RuleForm {
  return {
    name: rule.name,
    folder: rule.folder.id,
    hours: String(Math.round((rule.allowed_seconds / 3600) * 100) / 100),
    windowDays: String(rule.window_days ?? 180),
    autoBlock: !!rule.auto_block,
    enabled: rule.enabled ?? true,
  };
}

function validate(form: RuleForm): Partial<Record<keyof RuleForm, string>> {
  const errors: Partial<Record<keyof RuleForm, string>> = {};
  if (!form.name.trim()) errors.name = 'Name the rule, for example the course title.';
  if (!form.folder) errors.folder = 'Pick the folder this rule watches.';
  const hours = Number(form.hours);
  if (!form.hours.trim() || !Number.isFinite(hours) || hours * 3600 < 60)
    errors.hours = 'Allow at least 1 minute (0.02 hours).';
  else if (hours > 87_600) errors.hours = 'At most 87,600 hours (10 years).';
  const days = Number(form.windowDays);
  if (!Number.isInteger(days) || days < 1 || days > 3650)
    errors.windowDays = 'A whole number of days from 1 to 3,650.';
  return errors;
}

function RuleDialog({
  open,
  rule,
  onClose,
}: {
  open: boolean;
  rule: WatchTimeRule | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSaveWatchRule();
  const [form, setForm] = useState<RuleForm>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof RuleForm, string>>>({});
  useEffect(() => {
    if (!open) return;
    setForm(rule ? toForm(rule) : EMPTY);
    setErrors({});
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule]);
  const set = (changes: Partial<RuleForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(changes)) delete next[k as keyof RuleForm];
      return next;
    });
  };

  const submit = () => {
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    save.mutate(
      {
        id: rule?.id,
        name: form.name.trim(),
        folder_id: form.folder!,
        allowed_seconds: Math.round(Number(form.hours) * 3600),
        window_days: Number(form.windowDays),
        auto_block: form.autoBlock,
        enabled: form.enabled,
      },
      {
        onSuccess: () => {
          toast.success(rule ? 'Rule saved.' : 'Rule added.');
          onClose();
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'folder_not_found')
            setErrors({ folder: error.message });
          else if (error instanceof ApiError) {
            const fields = error.fieldErrors();
            setErrors({
              name: fields.name,
              folder: fields.folder_id,
              hours: fields.allowed_seconds,
              windowDays: fields.window_days,
            });
          }
        },
      },
    );
  };
  const general =
    save.error instanceof ApiError &&
    save.error.code !== 'folder_not_found' &&
    !Object.keys(save.error.fieldErrors()).length
      ? save.error.message
      : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      title={rule ? 'Edit watch-time rule' : 'Add a watch-time rule'}
      description="Viewers who watch a folder’s videos for longer than this within the window are flagged in the tracker."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={submit}>
            {rule ? 'Save rule' : 'Add rule'}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 pt-1"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {general ? <Alert severity="error">{general}</Alert> : null}
        <TextField
          label="Name"
          value={form.name}
          onChange={(e) => set({ name: e.target.value.slice(0, 80) })}
          error={!!errors.name}
          helperText={errors.name}
          placeholder="Data science course"
        />
        <FolderSelect
          size="medium"
          label="Folder"
          required
          value={form.folder}
          onChange={(folder) => set({ folder })}
          error={!!errors.folder}
          helperText={errors.folder ?? 'Videos in its subfolders count too.'}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            type="number"
            label="Time allowed (hours)"
            value={form.hours}
            onChange={(e) => set({ hours: e.target.value })}
            error={!!errors.hours}
            helperText={
              errors.hours ??
              (Number(form.hours) > 0
                ? `${formatWatchTime(Number(form.hours) * 3600)} of playback`
                : 'For example 3 times the course length.')
            }
            slotProps={{ htmlInput: { min: 0.02, step: 0.5 } }}
          />
          <TextField
            type="number"
            label="Window (days)"
            value={form.windowDays}
            onChange={(e) => set({ windowDays: e.target.value })}
            error={!!errors.windowDays}
            helperText={errors.windowDays ?? 'Counted back from today. Default 180.'}
            slotProps={{ htmlInput: { min: 1, max: 3650, step: 1 } }}
          />
        </div>
        <FormControlLabel
          control={
            <Switch
              checked={form.autoBlock}
              onChange={(e) => set({ autoBlock: e.target.checked })}
            />
          }
          label="Block viewers who go over (their userId is blocked until you unblock it)"
        />
        <FormControlLabel
          control={
            <Switch checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          }
          label="Rule is on"
        />
      </form>
    </Dialog>
  );
}

function ruleColumns(
  canManage: boolean,
  onEdit: (rule: WatchTimeRule) => void,
  onDelete: (rule: WatchTimeRule) => void,
): Column<WatchTimeRule>[] {
  return [
    {
      key: 'name',
      header: 'Rule',
      render: (r) => (
        <span className="grid">
          <span className="font-medium text-text">{r.name}</span>
          <span className="text-xs text-text-muted">
            {r.folder.path.join(' / ') || r.folder.name}
          </span>
        </span>
      ),
    },
    {
      key: 'allowed',
      header: 'Allowed',
      render: (r) => `${formatWatchTime(r.allowed_seconds)} in ${r.window_days ?? 180} days`,
    },
    {
      key: 'flagged',
      header: 'Flagged viewers',
      align: 'right',
      render: (r) => formatNumber(r.flagged_viewers),
    },
    {
      key: 'mode',
      header: 'When over',
      render: (r) =>
        r.auto_block ? (
          <Badge tone="danger" label="Block" />
        ) : (
          <Badge tone="warning" label="Flag" />
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) =>
        r.enabled === false ? <Badge label="Off" /> : <Badge tone="success" label="On" />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) =>
        canManage ? (
          <span className="inline-flex gap-1">
            <IconButton size="small" aria-label={`Edit ${r.name}`} onClick={() => onEdit(r)}>
              <EditRounded fontSize="small" />
            </IconButton>
            <IconButton size="small" aria-label={`Delete ${r.name}`} onClick={() => onDelete(r)}>
              <DeleteOutlineRounded fontSize="small" />
            </IconButton>
          </span>
        ) : null,
    },
  ];
}

export function WatchRulesTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const rules = useWatchRules();
  const remove = useDeleteWatchRule();
  const [editing, setEditing] = useState<WatchTimeRule | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<WatchTimeRule | null>(null);

  if (rules.isPending) return <Skeleton variant="rounded" height={240} />;
  if (rules.isError || !rules.data)
    return <ErrorState description={rules.error?.message} onRetry={() => void rules.refetch()} />;

  const envelope = rules.data;
  const intro = (
    <p className="text-sm text-text-muted">
      Set how long a viewer may watch a course (a folder) within a window, such as 3 times its
      length in 180 days. Viewers over it are flagged with the “Watch-time rule exceeded” finding,
      and with auto-block on, their userId is blocked.
    </p>
  );

  if (envelope.gated) {
    return (
      <div className="grid gap-4">
        {intro}
        <GatedSample feature={envelope.feature} plan={envelope.required_plan}>
          <Card padding="none">
            <DataTable
              caption="Sample watch-time rules"
              columns={ruleColumns(
                false,
                () => undefined,
                () => undefined,
              )}
              rows={envelope.sample?.rules ?? []}
              getRowId={(r) => String(r.id)}
            />
          </Card>
        </GatedSample>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">{intro}</div>
        {canManage ? (
          <Button startIcon={<AddRounded />} onClick={() => setCreating(true)}>
            Add rule
          </Button>
        ) : null}
      </div>
      <Card padding="none">
        <DataTable
          caption="Watch-time rules"
          columns={ruleColumns(canManage, setEditing, setDeleting)}
          rows={envelope.data?.rules}
          getRowId={(r) => String(r.id)}
          empty={{
            title: 'No watch-time rules yet',
            description: 'Add one per course to catch accounts shared between many viewers.',
          }}
        />
      </Card>
      <RuleDialog
        open={creating || !!editing}
        rule={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="Viewers stop being flagged by this rule. Blocks it already made stay until you unblock them."
        confirmLabel="Delete rule"
        variant="destructive"
        loading={remove.isPending}
        error={remove.error?.message}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success('Rule deleted.');
              setDeleting(null);
            },
          })
        }
      />
    </div>
  );
}

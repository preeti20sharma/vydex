/**
 * Security policies: reusable OTP rules (TTL, sites, countries and IPs, watermark, player) that
 * an OTP request applies with `policyId`. Viewers with VIEW_CONTENT see them read-only; changes
 * need MANAGE_SECURITY.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import MoreVertRounded from '@mui/icons-material/MoreVertRounded';
import PolicyRounded from '@mui/icons-material/PolicyRounded';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import {
  Button,
  Card,
  CardHeader,
  CodeBlock,
  DataTable,
  Dialog,
  DropdownMenu,
  SegmentedControl,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';

import { WatermarkBuilder } from '../../components/WatermarkBuilder';
import { useDeletePolicy, usePolicies, useSavePolicy, type Policy } from '../../lib/developers';
import { API_URL } from '../../lib/links';
import {
  usePlayerProfiles,
  useWatermarkTemplates,
  type PlayerProfile,
  type WatermarkTemplate,
} from '../../lib/playback';
import { formatDate } from '../../lib/videos';
import {
  MAX_TTL,
  MIN_TTL,
  serverErrors,
  toForm,
  toInput,
  validatePolicy,
  type PolicyErrors,
  type PolicyForm,
} from './policyForm';
import { DocsLink } from './shared';

function ttlLabel(ttl: number | null): string {
  if (ttl == null) return 'Default';
  if (ttl % 86400 === 0) return `${ttl / 86400} d`;
  if (ttl % 3600 === 0) return `${ttl / 3600} h`;
  if (ttl % 60 === 0) return `${ttl / 60} min`;
  return `${ttl} s`;
}

function rulesSummary(p: Policy): string {
  const parts: string[] = [];
  if (p.domains.length) parts.push(`${p.domains.length} site${p.domains.length > 1 ? 's' : ''}`);
  if (p.ip_geo.allow?.length) parts.push(`only ${p.ip_geo.allow.join(', ')}`);
  if (p.ip_geo.block?.length) parts.push(`not ${p.ip_geo.block.join(', ')}`);
  if (p.ip_geo.ips?.length) parts.push(`${p.ip_geo.ips.length} IP rule(s)`);
  return parts.join(' · ') || 'Any site or country';
}

// ----------------------------------------------------------------------------- dialog

function PolicyDialog({
  policy,
  readOnly,
  profiles,
  templates,
  onClose,
}: {
  policy: Policy | null;
  readOnly: boolean;
  profiles: PlayerProfile[] | undefined;
  templates: WatermarkTemplate[] | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const save = useSavePolicy();
  const [form, setForm] = useState<PolicyForm>(() => toForm(policy));
  const [submitted, setSubmitted] = useState(false);
  const [fromServer, setFromServer] = useState<PolicyErrors>({});
  const errors: PolicyErrors = { ...(submitted ? validatePolicy(form) : {}), ...fromServer };

  const set = (changes: Partial<PolicyForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setFromServer({});
  };

  const submit = () => {
    setSubmitted(true);
    if (Object.keys(validatePolicy(form)).length) return;
    save.mutate(
      { ...(policy ? { id: policy.id } : {}), ...toInput(form) },
      {
        onSuccess: () => {
          toast.success(policy ? 'Policy saved.' : 'Policy created.');
          onClose();
        },
        onError: (e) => setFromServer(serverErrors(e)),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="md"
      title={readOnly ? (policy?.name ?? 'Policy') : policy ? 'Edit policy' : 'New policy'}
      description={
        readOnly
          ? 'You can view policies. Ask an owner or admin to change them.'
          : 'Rules every OTP that names this policy gets, unless the request sets them itself.'
      }
    >
      <form
        className="grid gap-5"
        noValidate
        aria-label="Policy"
        onSubmit={(e) => {
          e.preventDefault();
          if (!readOnly) submit();
        }}
      >
        {errors.form ? <Alert severity="error">{errors.form}</Alert> : null}
        <fieldset disabled={readOnly} className="m-0 grid gap-4 border-0 p-0">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <TextField
              label="Name"
              placeholder="Course videos"
              autoFocus={!readOnly}
              value={form.name}
              onChange={(e) => set({ name: e.target.value.slice(0, 80) })}
              error={!!errors.name}
              helperText={errors.name}
            />
            <TextField
              label="OTP lifetime (seconds)"
              placeholder="Default (300)"
              inputMode="numeric"
              value={form.ttl}
              onChange={(e) => set({ ttl: e.target.value.replace(/[^\d]/g, '') })}
              error={!!errors.ttl}
              helperText={errors.ttl ?? `${MIN_TTL} to ${MAX_TTL}`}
            />
          </div>
          <TextField
            label="Description (optional)"
            value={form.description}
            onChange={(e) => set({ description: e.target.value.slice(0, 300) })}
            error={!!errors.description}
            helperText={errors.description}
          />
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
              error={!!errors.allow}
              helperText={errors.allow ?? 'Two-letter codes'}
            />
            <TextField
              label="Not in these countries"
              placeholder="FR"
              value={form.block}
              onChange={(e) => set({ block: e.target.value })}
              error={!!errors.block}
              helperText={errors.block ?? 'Two-letter codes'}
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
          {errors.rules ? <Alert severity="error">{errors.rules}</Alert> : null}
          <TextField
            select
            label="Player"
            value={form.player}
            onChange={(e) => set({ player: e.target.value })}
            error={!!errors.player}
            helperText={errors.player}
          >
            <MenuItem value="">Default player</MenuItem>
            {(profiles ?? []).map((p) => (
              <MenuItem key={p.id} value={String(p.id)}>
                {p.name}
                {p.is_default ? ' (default)' : ''}
              </MenuItem>
            ))}
          </TextField>
        </fieldset>

        <Card padding="md">
          <CardHeader
            title="Watermark"
            description="Variables such as {email} are filled from the viewer details in each OTP request."
            action={
              <SegmentedControl
                aria-label="Watermark source"
                size="sm"
                value={form.watermarkMode}
                onChange={(watermarkMode) => !readOnly && set({ watermarkMode })}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'layers', label: 'Layers' },
                  { value: 'template', label: 'Template' },
                ]}
              />
            }
          />
          <div className="grid gap-3 pt-3">
            {form.watermarkMode === 'layers' ? (
              <WatermarkBuilder
                value={form.layers}
                onChange={(layers) => set({ layers })}
                disabled={readOnly}
              />
            ) : form.watermarkMode === 'template' ? (
              <TextField
                select
                size="small"
                label="Watermark template"
                value={form.template}
                disabled={readOnly}
                onChange={(e) => set({ template: e.target.value })}
              >
                {(templates ?? []).length ? null : (
                  <MenuItem value="" disabled>
                    No templates yet. Make one in Player studio.
                  </MenuItem>
                )}
                {(templates ?? []).map((t) => (
                  <MenuItem key={t.id} value={String(t.id)}>
                    {t.name}
                  </MenuItem>
                ))}
              </TextField>
            ) : (
              <p className="text-sm text-text-muted">
                No watermark unless the OTP request adds one.
              </p>
            )}
            {errors.watermark ? <Alert severity="error">{errors.watermark}</Alert> : null}
          </div>
        </Card>

        <FormControlLabel
          disabled
          control={<Switch checked={false} />}
          label={
            <span className="grid">
              <span className="text-sm font-semibold">Allow offline playback</span>
              <span className="text-xs text-text-muted">Available with a DRM provider.</span>
            </span>
          }
        />

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {readOnly ? null : (
            <Button type="submit" loading={save.isPending}>
              {policy ? 'Save policy' : 'Create policy'}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

// ----------------------------------------------------------------------------- usage

function HowToUse({ example }: { example: string }) {
  const code = `curl -X POST '${API_URL}/v1/videos/<VIDEO_ID>/otp' \\
  -H 'Authorization: Apisecret <API_SECRET>' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "policyId": "${example}",
    "userId": "user-1042",
    "email": "sam@example.com"
  }'`;
  return (
    <Card padding="md">
      <CardHeader
        title="Use a policy"
        description="Name it in the OTP request. The policy fills in only what the request leaves out."
        action={<DocsLink page="policies">Policies guide</DocsLink>}
      />
      <div className="grid gap-4 pt-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CodeBlock samples={[{ label: 'cURL', language: 'bash', code }]} />
        <div className="text-sm text-text-muted">
          <p className="font-semibold text-text">How the two merge</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Any field the request sends wins, whole: <code>ttl</code>, <code>whitelisthref</code>,{' '}
              <code>ipGeo</code>, <code>annotate</code> or <code>watermarkTemplateId</code>, and{' '}
              <code>player</code>.
            </li>
            <li>
              <code>ipGeo</code> replaces the policy’s country and IP rules as a whole; it is not
              merged key by key.
            </li>
            <li>
              An empty value counts as sent: <code>{'"whitelisthref": ""'}</code> drops the policy’s
              site rule for that OTP.
            </li>
            <li>
              Viewer details (<code>userId</code>, <code>name</code>, <code>email</code>) always
              come from the request.
            </li>
          </ul>
        </div>
      </div>
    </Card>
  );
}

// ----------------------------------------------------------------------------- tab

export function PoliciesTab({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const policies = usePolicies();
  const profiles = usePlayerProfiles();
  const templates = useWatermarkTemplates();
  const remove = useDeletePolicy();
  // `undefined` closed, `null` creating, a policy editing or viewing.
  const [open, setOpen] = useState<Policy | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Policy | null>(null);

  const profileName = (id: number | null) =>
    id ? (profiles.data?.find((p) => p.id === id)?.name ?? `#${id}`) : 'Default';
  const templateName = (id: number | null) =>
    id ? (templates.data?.find((t) => t.id === id)?.name ?? `#${id}`) : '';

  const columns: Column<Policy>[] = [
    {
      key: 'name',
      header: 'Policy',
      render: (p) => (
        <span className="grid">
          <span className="font-medium text-text">{p.name}</span>
          <span className="text-xs text-text-muted">
            <span className="font-mono">policyId {p.id}</span>
            {p.description ? ` · ${p.description}` : ''}
          </span>
        </span>
      ),
    },
    { key: 'ttl', header: 'OTP lifetime', render: (p) => ttlLabel(p.ttl) },
    { key: 'rules', header: 'Rules', render: (p) => rulesSummary(p) },
    {
      key: 'watermark',
      header: 'Watermark',
      render: (p) =>
        p.watermark_template
          ? templateName(p.watermark_template)
          : p.watermark.length
            ? `${p.watermark.length} layer${p.watermark.length > 1 ? 's' : ''}`
            : 'None',
    },
    { key: 'player', header: 'Player', render: (p) => profileName(p.player) },
    { key: 'updated', header: 'Updated', render: (p) => formatDate(p.updated_at) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (p) =>
        canEdit ? (
          <DropdownMenu
            trigger={(props) => (
              <IconButton {...props} size="small" aria-label={`Actions for ${p.name}`}>
                <MoreVertRounded fontSize="small" />
              </IconButton>
            )}
            items={[
              { key: 'edit', label: 'Edit', onSelect: () => setOpen(p) },
              {
                key: 'delete',
                label: 'Delete',
                danger: true,
                separated: true,
                onSelect: () => setDeleting(p),
              },
            ]}
          />
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setOpen(p)}>
            View
          </Button>
        ),
    },
  ];

  return (
    <div className="grid gap-6">
      {canEdit ? null : (
        <Alert severity="info">
          You can view policies. Changing them needs the Manage security permission.
        </Alert>
      )}
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div>
            <h2 className="font-heading text-h4 text-text">Security policies</h2>
            <p className="text-sm text-text-muted">
              Reusable OTP rules: lifetime, sites, countries and IPs, watermark and player.
            </p>
          </div>
          {canEdit ? (
            <Button startIcon={<AddRounded />} onClick={() => setOpen(null)}>
              New policy
            </Button>
          ) : null}
        </div>
        <div className="pt-3">
          <DataTable
            caption="Security policies"
            columns={columns}
            rows={policies.data}
            getRowId={(p) => String(p.id)}
            loading={policies.isPending}
            error={policies.isError}
            onRetry={() => void policies.refetch()}
            empty={{
              icon: <PolicyRounded />,
              title: 'No policies yet',
              description:
                'Save the rules you send with every OTP once, then name them with policyId.',
            }}
          />
        </div>
      </Card>
      <HowToUse example={String(policies.data?.[0]?.id ?? '<POLICY_ID>')} />

      {open !== undefined ? (
        <PolicyDialog
          key={open?.id ?? 'new'}
          policy={open}
          readOnly={!canEdit}
          profiles={profiles.data}
          templates={templates.data}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        maxWidth="xs"
        title="Delete this policy?"
        description={
          deleting
            ? `OTP requests that name policy ${deleting.id} (“${deleting.name}”) fail with policy_not_found from now on.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                deleting &&
                remove.mutate(deleting.id, {
                  onSuccess: () => toast.success('Policy deleted.'),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setDeleting(null),
                })
              }
            >
              Delete policy
            </Button>
          </>
        }
      />
    </div>
  );
}

/**
 * Settings, Organization: GDPR data export (owners and admins) and deleting the organization
 * (owners). See apps/accounts/gdpr.py for what each one does on the server.
 */
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import TextField from '@mui/material/TextField';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  SkeletonText,
  formatBytes,
  useToast,
} from '@vaultstream/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { api, ApiError, unwrap, type Me } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { can } from '../../lib/permissions';
import { keys, queryClient } from '../../lib/queries';

const EXPORTS = ['organization-exports'] as const;

const STATUS_LABEL: Record<string, string> = {
  pending: 'Being prepared',
  ready: 'Ready',
  failed: 'Failed',
  expired: 'Expired',
};

function DataExportCard() {
  const toast = useToast();
  const exports = useQuery({
    queryKey: EXPORTS,
    queryFn: () => unwrap(api.GET('/api/app/organization/exports/')),
    // Check again while an export is being prepared.
    refetchInterval: (query) =>
      query.state.data?.some((e) => e.status === 'pending') ? 3000 : false,
  });
  const request = useMutation({
    mutationFn: () => unwrap(api.POST('/api/app/organization/exports/')),
    onSuccess: async () => {
      toast.success("Export requested. We'll email you when it's ready.");
      await queryClient.invalidateQueries({ queryKey: EXPORTS });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader
        title="Export your data"
        description="A ZIP of JSON files with your organization's records: team, videos and their captions and chapters, players, policies, live streams and chat, analytics findings, invoices, tickets and the audit log. Secrets such as API keys are never included. Each export can be downloaded for 7 days."
        action={
          <Button
            size="sm"
            variant="outline"
            loading={request.isPending}
            onClick={() => request.mutate()}
          >
            Request export
          </Button>
        }
      />
      {exports.isPending ? (
        <SkeletonText lines={2} />
      ) : exports.isError ? (
        <ErrorState title="Exports didn't load" onRetry={() => void exports.refetch()} />
      ) : exports.data.length === 0 ? (
        <EmptyState compact title="No exports yet" description="Request one to get a copy." />
      ) : (
        <ul className="grid gap-2" aria-label="Data exports">
          {exports.data.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium text-text">{formatDate(row.created_at)}</span>
                <span className="text-text-muted">
                  {' · '}
                  {STATUS_LABEL[row.status] ?? row.status}
                  {row.status === 'ready' ? ` · ${formatBytes(row.size)}` : ''}
                  {row.status === 'ready' && row.expires_at
                    ? ` · until ${formatDate(row.expires_at)}`
                    : ''}
                  {row.requested_by ? ` · ${row.requested_by}` : ''}
                </span>
              </span>
              {row.status === 'ready' ? (
                <a
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                  href={`/api/app/organization/exports/${row.id}/download/`}
                  download
                >
                  <DownloadRounded fontSize="small" aria-hidden />
                  Download
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DeleteOrganizationCard({ me }: { me: Me }) {
  const navigate = useNavigate();
  const name = me.active!.organization.name;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/app/organization/delete/', { body: { confirm: typed.trim() } })),
    onSuccess: async () => {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: keys.me });
      void navigate('/', { replace: true });
    },
  });
  const error = remove.error instanceof ApiError ? remove.error.message : null;

  return (
    <Card>
      <CardHeader
        title="Delete organization"
        description="Playback, API keys and webhooks stop at once. Then every video file, caption, live recording, analytics event and record is deleted for good. Paid invoices are kept, without your name, because tax law requires it. Export your data first."
      />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 p-4">
        <p className="text-sm text-text-muted">This can't be undone.</p>
        <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
          Delete organization
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        title={`Delete ${name}?`}
        description="Everyone loses access and every video stops playing. Type the organization's name to confirm."
        confirmLabel="Delete for good"
        variant="destructive"
        loading={remove.isPending}
        error={error}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          setOpen(false);
          setTyped('');
          remove.reset();
        }}
      >
        <TextField
          autoFocus
          label="Organization name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          helperText={`Type ${name}`}
        />
      </ConfirmDialog>
    </Card>
  );
}

export function DataSettings({ me }: { me: Me }) {
  if (!can(me, 'manage_org')) return null;
  return (
    <>
      <DataExportCard />
      {can(me, 'delete_org') ? <DeleteOrganizationCard me={me} /> : null}
    </>
  );
}

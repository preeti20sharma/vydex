import { zodResolver } from '@hookform/resolvers/zod';
import MoreVertRounded from '@mui/icons-material/MoreVertRounded';
import PersonAddRounded from '@mui/icons-material/PersonAddRounded';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useMutation } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Dialog,
  DropdownMenu,
  ErrorState,
  SkeletonCard,
  UsageMeter,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';

import { ButtonLink } from '../components/ButtonLink';
import { FormAlert } from '../components/FormAlert';
import { PageHeader } from '../components/PageHeader';
import { api, ApiError, unwrap, type Invitation, type Member, type Role } from '../lib/api';
import { keys, queryClient, resetUserData, useMe, useTeam } from '../lib/queries';
import { can, ROLE_SUMMARY } from '../lib/permissions';

const ROLES: { value: Role; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'admin', label: 'Admin' },
  { value: 'uploader', label: 'Uploader' },
  { value: 'analyst', label: 'Analyst' },
  { value: 'billing', label: 'Billing' },
];

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
  role: z.enum(['owner', 'admin', 'uploader', 'analyst', 'billing']),
});
type InviteInput = z.infer<typeof inviteSchema>;

function InviteDialog({
  open,
  onClose,
  isOwner,
}: {
  open: boolean;
  onClose: () => void;
  isOwner: boolean;
}) {
  const toast = useToast();
  const form = useForm<InviteInput>({
    resolver: zodResolver(inviteSchema),
    mode: 'onChange',
    defaultValues: { email: '', role: 'uploader' },
  });
  const invite = useMutation({
    mutationFn: (body: InviteInput) => unwrap(api.POST('/api/app/team/invitations/', { body })),
    onSuccess: async (created) => {
      toast.success(`Invitation sent to ${created.email}.`);
      await queryClient.invalidateQueries({ queryKey: keys.team });
      form.reset();
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fields = error.fieldErrors();
        if (fields.email) form.setError('email', { message: fields.email });
      }
    },
  });
  const role = form.watch('role');
  const { errors, isValid } = form.formState;
  const general =
    invite.error instanceof ApiError && !Object.keys(invite.error.fieldErrors()).length
      ? [invite.error.message]
      : [];

  return (
    <Dialog
      open={open}
      onClose={() => {
        invite.reset();
        onClose();
      }}
      title="Invite a teammate"
      description="They get an email with a link that works for 7 days."
      maxWidth="xs"
    >
      <form noValidate onSubmit={form.handleSubmit((v) => invite.mutate(v))} className="grid gap-4">
        <FormAlert messages={general} />
        <TextField
          label="Email"
          type="email"
          autoFocus
          {...form.register('email')}
          error={!!errors.email}
          helperText={errors.email?.message}
        />
        <Controller
          control={form.control}
          name="role"
          render={({ field }) => (
            <TextField select label="Role" {...field} helperText={ROLE_SUMMARY[role]}>
              {ROLES.filter((r) => isOwner || r.value !== 'owner').map((r) => (
                <MenuItem key={r.value} value={r.value}>
                  {r.label}
                </MenuItem>
              ))}
            </TextField>
          )}
        />
        <Button
          type="submit"
          disabled={!isValid}
          loading={invite.isPending}
          startIcon={<PersonAddRounded />}
        >
          Send invitation
        </Button>
      </form>
    </Dialog>
  );
}

function RemoveDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: (m: Member) =>
      unwrap(api.DELETE('/api/app/team/members/{id}/', { params: { path: { id: m.id } } })),
    onSuccess: async (_data, m) => {
      onClose();
      if (m.is_you) {
        toast.info('You left the organization.');
        await resetUserData();
        navigate('/');
        return;
      }
      toast.success(`${m.email} was removed.`);
      await queryClient.invalidateQueries({ queryKey: keys.team });
    },
  });
  const leaving = member?.is_you;
  return (
    <Dialog
      open={!!member}
      onClose={() => {
        remove.reset();
        onClose();
      }}
      title={leaving ? 'Leave this organization?' : `Remove ${member?.name ?? ''}?`}
      description={
        leaving
          ? 'You will lose access to its videos and settings until someone invites you again.'
          : `${member?.email ?? ''} loses access straight away. Their uploads stay in the library.`
      }
      maxWidth="xs"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            loading={remove.isPending}
            onClick={() => member && remove.mutate(member)}
          >
            {leaving ? 'Leave' : 'Remove'}
          </Button>
        </>
      }
    >
      <FormAlert messages={remove.error instanceof ApiError ? [remove.error.message] : []} />
    </Dialog>
  );
}

export function TeamPage() {
  const { data: me } = useMe();
  const team = useTeam();
  const toast = useToast();
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const manage = can(me, 'manage_team');
  const isOwner = me?.active?.organization.role === 'owner';

  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: number; role: Role }) =>
      unwrap(
        api.PATCH('/api/app/team/members/{id}/', { params: { path: { id } }, body: { role } }),
      ),
    onSuccess: async (m) => {
      toast.saved();
      await queryClient.invalidateQueries({ queryKey: keys.team });
      if (m.is_you) await queryClient.invalidateQueries({ queryKey: keys.me });
    },
    onError: (error) =>
      toast.error(error instanceof ApiError ? error.message : 'Could not change the role.'),
  });
  const inviteAction = useMutation({
    mutationFn: ({ invite, action }: { invite: Invitation; action: 'resend' | 'revoke' }) =>
      action === 'resend'
        ? unwrap(
            api.POST('/api/app/team/invitations/{id}/resend/', {
              params: { path: { id: invite.id } },
            }),
          )
        : unwrap(
            api.DELETE('/api/app/team/invitations/{id}/', { params: { path: { id: invite.id } } }),
          ),
    onSuccess: async (_d, { invite, action }) => {
      toast.success(
        action === 'resend'
          ? `Sent again to ${invite.email}.`
          : `Invitation for ${invite.email} revoked.`,
      );
      await queryClient.invalidateQueries({ queryKey: keys.team });
    },
    onError: (error) =>
      toast.error(error instanceof ApiError ? error.message : 'Something went wrong.'),
  });

  if (team.isPending) {
    return (
      <>
        <PageHeader title="Team" />
        <SkeletonCard height={260} />
      </>
    );
  }
  if (team.isError) {
    return (
      <>
        <PageHeader title="Team" />
        <ErrorState onRetry={() => void team.refetch()} />
      </>
    );
  }

  const { members, invitations, seats_used: used, seat_limit: limit } = team.data;
  const full = limit !== null && used >= limit;
  const editable = (m: Member) => manage && !m.is_you && (isOwner || m.role !== 'owner');

  const memberColumns: Column<Member>[] = [
    {
      key: 'member',
      header: 'Member',
      render: (m) => (
        <div>
          <span className="flex items-center gap-2 font-medium text-text">
            {m.name}
            {m.is_you ? <Badge tone="neutral" label="You" /> : null}
          </span>
          <span className="text-sm text-text-muted">{m.email}</span>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Permission',
      width: 200,
      render: (m) =>
        editable(m) ? (
          <TextField
            select
            size="small"
            value={m.role}
            aria-label={`Role for ${m.email}`}
            disabled={changeRole.isPending}
            onChange={(e) => changeRole.mutate({ id: m.id, role: e.target.value as Role })}
            className="min-w-[150px]"
          >
            {ROLES.filter((r) => isOwner || r.value !== 'owner').map((r) => (
              <MenuItem key={r.value} value={r.value}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
        ) : (
          <span className="capitalize">{m.role}</span>
        ),
    },
    { key: 'since', header: 'Active from', width: 150, render: (m) => formatDate(m.active_from) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      width: 64,
      render: (m) =>
        m.is_you || editable(m) ? (
          <DropdownMenu
            trigger={(props) => (
              <IconButton {...props} size="small" aria-label={`Actions for ${m.email}`}>
                <MoreVertRounded fontSize="small" />
              </IconButton>
            )}
            items={[
              m.is_you
                ? {
                    key: 'leave',
                    label: 'Leave organization',
                    danger: true,
                    onSelect: () => setRemoving(m),
                  }
                : {
                    key: 'remove',
                    label: 'Remove from team',
                    danger: true,
                    onSelect: () => setRemoving(m),
                  },
            ]}
          />
        ) : null,
    },
  ];

  const inviteColumns: Column<Invitation>[] = [
    {
      key: 'email',
      header: 'Email',
      render: (i) => <span className="font-medium text-text">{i.email}</span>,
    },
    {
      key: 'role',
      header: 'Permission',
      width: 140,
      render: (i) => <span className="capitalize">{i.role}</span>,
    },
    { key: 'by', header: 'Invited by', width: 160, render: (i) => i.invited_by ?? '—' },
    { key: 'expires', header: 'Expires', width: 140, render: (i) => formatDate(i.expires_at) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      width: 64,
      render: (i) => (
        <DropdownMenu
          trigger={(props) => (
            <IconButton {...props} size="small" aria-label={`Actions for invitation to ${i.email}`}>
              <MoreVertRounded fontSize="small" />
            </IconButton>
          )}
          items={[
            {
              key: 'resend',
              label: 'Send again',
              onSelect: () => inviteAction.mutate({ invite: i, action: 'resend' }),
            },
            {
              key: 'revoke',
              label: 'Revoke',
              danger: true,
              onSelect: () => inviteAction.mutate({ invite: i, action: 'revoke' }),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Team"
        lede="Who can use this organization, and what each person may do."
        action={
          manage ? (
            <Button
              startIcon={<PersonAddRounded />}
              onClick={() => setInviting(true)}
              disabled={full}
              title={full ? 'All seats are in use' : undefined}
            >
              Invite teammate
            </Button>
          ) : null
        }
      />

      {limit !== null ? (
        <Card className="mb-6" padding="sm">
          <UsageMeter label="Team seats" used={used} total={limit} format={(n) => `${n}`} />
          <p className="mt-2 text-xs text-text-muted">
            Members and pending invitations both use a seat.
            {full
              ? ' All seats are in use: remove someone, revoke an invitation or upgrade your plan.'
              : ''}
          </p>
          {full && can(me, 'manage_billing') ? (
            <ButtonLink to="/billing" size="sm" variant="outline" className="mt-3">
              See plans
            </ButtonLink>
          ) : null}
        </Card>
      ) : null}

      <Card padding="none" className="overflow-hidden">
        <div className="px-6 pt-5">
          <CardHeader
            title="Members"
            description={`${members.length} ${members.length === 1 ? 'person' : 'people'}`}
          />
        </div>
        <DataTable
          caption="Team members"
          columns={memberColumns}
          rows={members}
          getRowId={(m) => String(m.id)}
        />
      </Card>

      {manage ? (
        <Card padding="none" className="mt-6 overflow-hidden">
          <div className="px-6 pt-5">
            <CardHeader
              title="Pending invitations"
              description="Links work for 7 days. Sending again issues a new link."
            />
          </div>
          <DataTable
            caption="Pending invitations"
            columns={inviteColumns}
            rows={invitations}
            getRowId={(i) => String(i.id)}
            empty={{
              title: 'No pending invitations',
              description: 'Invite a teammate to share the work.',
              compact: true,
            }}
          />
        </Card>
      ) : null}

      <Card className="mt-6">
        <CardHeader title="Roles" description="What each permission level can do." />
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r.value} className="flex flex-col-reverse">
              <dd className="text-sm text-text-muted">{ROLE_SUMMARY[r.value]}</dd>
              <dt className="font-semibold text-text">{r.label}</dt>
            </div>
          ))}
        </dl>
      </Card>

      <InviteDialog open={inviting} onClose={() => setInviting(false)} isOwner={isOwner} />
      <RemoveDialog member={removing} onClose={() => setRemoving(null)} />
    </>
  );
}

import GroupAddRounded from '@mui/icons-material/GroupAddRounded';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, SkeletonText, useToast } from '@vaultstream/ui';
import { useNavigate, useParams } from 'react-router';

import { ButtonLink } from '../components/ButtonLink';
import { FormAlert } from '../components/FormAlert';
import { api, ApiError, unwrap } from '../lib/api';
import { authApi } from '../lib/auth';
import { resetUserData, useSession } from '../lib/queries';
import { AuthHeading } from './AuthLayout';

const STATUS_TEXT: Record<string, string> = {
  accepted: 'This invitation has already been accepted.',
  revoked: 'This invitation was withdrawn. Ask the person who invited you for a new one.',
  expired: 'This invitation has expired. Ask the person who invited you to send it again.',
};

/** Opened from the invitation email, signed in or not. */
export function InvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const session = useSession();
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () =>
      unwrap(api.GET('/api/app/invitations/{token}/', { params: { path: { token } } })),
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/app/invitations/{token}/accept/', { params: { path: { token } } })),
    onSuccess: async (me) => {
      await resetUserData();
      toast.success(`You joined ${me.active?.organization.name ?? 'the organization'}.`);
      navigate('/', { replace: true });
    },
  });
  const signOut = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => resetUserData(),
  });

  if (invite.isPending || session.isPending) return <SkeletonText lines={4} />;
  if (invite.isError) {
    return (
      <>
        <AuthHeading
          title="Invitation not found"
          lede="This link is not valid. Check that you copied all of it."
        />
        <ButtonLink to="/" variant="outline" fullWidth>
          Go to the dashboard
        </ButtonLink>
      </>
    );
  }

  const data = invite.data;
  const here = `/invite/${encodeURIComponent(token)}`;
  const signedIn = session.data?.authenticated;
  const signedInAs = session.data?.response.data?.user?.email;
  const wrongAccount =
    signedIn && signedInAs && signedInAs.toLowerCase() !== data.email.toLowerCase();

  return (
    <>
      <span
        aria-hidden
        className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary"
      >
        <GroupAddRounded />
      </span>
      <AuthHeading
        title={`Join ${data.organization}`}
        lede={
          <>
            {data.invited_by ?? 'A teammate'} invited{' '}
            <strong className="text-text">{data.email}</strong> to join as{' '}
            <strong className="text-text">{data.role}</strong>.
          </>
        }
      />
      {data.status !== 'pending' ? (
        <FormAlert messages={[STATUS_TEXT[data.status] ?? 'This invitation cannot be used.']} />
      ) : wrongAccount ? (
        <>
          <FormAlert
            severity="warning"
            messages={[
              `You are signed in as ${signedInAs}. Sign out, then sign in or sign up as ${data.email}.`,
            ]}
          />
          <Button
            fullWidth
            variant="outline"
            loading={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            Sign out
          </Button>
        </>
      ) : signedIn ? (
        <>
          <FormAlert messages={accept.error instanceof ApiError ? [accept.error.message] : []} />
          <Button fullWidth size="lg" loading={accept.isPending} onClick={() => accept.mutate()}>
            Accept invitation
          </Button>
        </>
      ) : (
        <div className="grid gap-3">
          <ButtonLink
            to={`/auth/signup?email=${encodeURIComponent(data.email)}&org=${encodeURIComponent(data.organization)}`}
            fullWidth
            size="lg"
          >
            Create account and join
          </ButtonLink>
          <ButtonLink
            to={`/auth/login?email=${encodeURIComponent(data.email)}&next=${encodeURIComponent(here)}`}
            variant="outline"
            fullWidth
          >
            I already have an account
          </ButtonLink>
        </div>
      )}
    </>
  );
}

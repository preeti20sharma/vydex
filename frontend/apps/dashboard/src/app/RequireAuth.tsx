import { ErrorState, Logo, SkeletonCard } from '@vaultstream/ui';
import { Navigate, Outlet, useLocation } from 'react-router';

import { useMe, useSession } from '../lib/queries';
import { NoOrganizationPage } from '../pages/NoOrganizationPage';

function FullPageLoading() {
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-bg"
      aria-busy="true"
    >
      <Logo />
      <div className="w-72">
        <SkeletonCard height={96} />
      </div>
    </div>
  );
}

/** Signed-in pages: redirect to sign-in when needed, and to org setup when the user has none. */
export function RequireAuth() {
  const location = useLocation();
  const session = useSession();
  const me = useMe(!!session.data?.authenticated);

  if (session.isPending) return <FullPageLoading />;
  if (session.isError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg p-6">
        <ErrorState
          onRetry={() => void session.refetch()}
          description="We could not reach the server."
        />
      </div>
    );
  }
  if (!session.data.authenticated) {
    const pending = session.data.response.data?.flows?.find((f) => f.is_pending)?.id;
    if (pending === 'verify_email') return <Navigate to="/auth/verify-email" replace />;
    if (pending === 'mfa_authenticate') return <Navigate to="/auth/2fa" replace />;
    const next = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={next === '/' ? '/auth/login' : `/auth/login?next=${encodeURIComponent(next)}`}
        replace
      />
    );
  }
  if (me.isPending) return <FullPageLoading />;
  if (me.isError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg p-6">
        <ErrorState onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data.organizations.length) return <NoOrganizationPage />;
  return <Outlet />;
}

/** Sign-in and signup pages bounce signed-in users into the app. */
export function GuestOnly() {
  const session = useSession();
  if (session.isPending) return <FullPageLoading />;
  if (session.data?.authenticated) return <Navigate to="/" replace />;
  return <Outlet />;
}

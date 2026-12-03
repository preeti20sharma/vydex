import { Button, Logo } from '@vaultstream/ui';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { CreateOrganizationForm } from '../app/CreateOrganizationDialog';
import { authApi } from '../lib/auth';
import { resetUserData } from '../lib/queries';

/** A signed-in user who belongs to no organization (left or removed from all of them). */
export function NoOrganizationPage() {
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: authApi.logout,
    onSuccess: async () => {
      await resetUserData();
      navigate('/auth/login', { replace: true });
    },
  });
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center bg-bg p-6">
      <div className="w-full max-w-[440px] rounded-card border border-border bg-card p-8 shadow-card">
        <Logo />
        <h1 className="mt-8 font-heading text-h3 text-text">Create an organization</h1>
        <p className="mb-6 mt-2 text-sm text-text-muted">
          You are not part of any organization. Create one, or open an invitation link from a
          teammate.
        </p>
        <CreateOrganizationForm />
        <Button
          variant="ghost"
          fullWidth
          className="mt-3"
          loading={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          Sign out
        </Button>
      </div>
    </main>
  );
}

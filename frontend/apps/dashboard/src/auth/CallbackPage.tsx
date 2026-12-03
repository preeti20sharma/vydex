import { SkeletonText } from '@vaultstream/ui';
import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { authApi, nextAuthStep } from '../lib/auth';
import { resetUserData } from '../lib/queries';

/** Where Google or Microsoft send the browser back to after allauth finishes the OAuth dance. */
export function CallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const error = params.get('error');
    if (error) {
      navigate(`/auth/login?error=${encodeURIComponent(error)}`, { replace: true });
      return;
    }
    void authApi.session().then(async (response) => {
      const step = nextAuthStep(response);
      if (step === 'done') {
        await resetUserData();
        navigate('/', { replace: true });
      } else if (step === 'mfa') navigate('/auth/2fa', { replace: true });
      else if (step === 'verify_email') navigate('/auth/verify-email', { replace: true });
      else navigate('/auth/login?error=unknown', { replace: true });
    });
  }, [navigate, params]);

  return (
    <div aria-busy="true" aria-live="polite">
      <p className="mb-4 text-sm text-text-muted">Signing you in…</p>
      <SkeletonText lines={3} />
    </div>
  );
}

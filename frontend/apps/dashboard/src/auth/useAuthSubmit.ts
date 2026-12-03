import { useState } from 'react';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';

import { nextAuthStep, splitErrors, type AuthResponse } from '../lib/auth';
import { keys, queryClient, resetUserData } from '../lib/queries';

/** Only same-app paths are allowed as a post-login destination. */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/auth')) return '/';
  return raw;
}

/**
 * Shared handling for every auth form: field errors from the server, the general message, and
 * where to go next (verify email, two-factor, or into the app).
 */
export function useAuthSubmit<T extends FieldValues>(setError?: UseFormSetError<T>) {
  const navigate = useNavigate();
  const location = useLocation();
  const [general, setGeneral] = useState<string[]>([]);
  const next = safeNext(new URLSearchParams(location.search).get('next'));

  async function handle(response: AuthResponse, extraState: Record<string, unknown> = {}) {
    setGeneral([]);
    const step = nextAuthStep(response);
    if (step === 'done') {
      await resetUserData();
      navigate(next, { replace: true });
      return step;
    }
    if (step === 'verify_email' || step === 'mfa') {
      // The response already describes the session (which step is pending); keep it.
      queryClient.setQueryData(keys.session, { authenticated: false, response });
    }
    if (step === 'verify_email') {
      navigate('/auth/verify-email', { state: { next, ...extraState } });
      return step;
    }
    if (step === 'mfa') {
      navigate(`/auth/2fa?next=${encodeURIComponent(next)}`);
      return step;
    }
    const { fields, general: messages } = splitErrors(response.errors);
    let unmatched = [...messages];
    for (const [param, message] of Object.entries(fields)) {
      const field = param === 'key' ? 'code' : param;
      if (setError) setError(field as Path<T>, { type: 'server', message });
      else unmatched.push(message);
    }
    if (!unmatched.length && !Object.keys(fields).length) {
      unmatched = ['Something went wrong. Please try again.'];
    }
    setGeneral(unmatched);
    return step;
  }

  return { handle, general, setGeneral, next };
}

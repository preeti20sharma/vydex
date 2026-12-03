import { zodResolver } from '@hookform/resolvers/zod';
import MarkEmailReadRounded from '@mui/icons-material/MarkEmailReadRounded';
import TextField from '@mui/material/TextField';
import { Button, useToast } from '@vaultstream/ui';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router';

import { ButtonLink } from '../components/ButtonLink';
import { FormAlert } from '../components/FormAlert';
import { authApi } from '../lib/auth';
import { useSession } from '../lib/queries';
import { AuthHeading } from './AuthLayout';
import { verifyCodeSchema } from './schemas';
import { useAuthSubmit } from './useAuthSubmit';

const RESEND_SECONDS = 60;

/** Shown after signup (or a sign-in before verifying): type the code from the email. */
export function VerifyEmailPage() {
  const location = useLocation();
  const email = (location.state as { email?: string } | null)?.email;
  const session = useSession();
  const toast = useToast();
  const form = useForm<{ code: string }, unknown, { code: string }>({
    resolver: zodResolver(verifyCodeSchema),
    mode: 'onChange',
    defaultValues: { code: '' },
  });
  const { handle, general, setGeneral } = useAuthSubmit(form.setError);
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const pending = session.data?.response.data?.flows?.some(
    (f) => f.id === 'verify_email' && f.is_pending,
  );

  if (session.isSuccess && !pending && !session.data.authenticated) {
    return (
      <>
        <AuthHeading
          title="Confirm your email"
          lede="This confirmation has expired or was opened in another browser. Sign in and we will send you a new code."
        />
        <ButtonLink to="/auth/login" fullWidth size="lg">
          Sign in
        </ButtonLink>
      </>
    );
  }

  const onSubmit = form.handleSubmit(async ({ code }) => {
    await handle(await authApi.verifyEmail(code));
  });

  async function resend() {
    setResending(true);
    const response = await authApi.resendVerification();
    setResending(false);
    if (response.status === 200) {
      toast.success('We sent you a new code.');
      setCooldown(RESEND_SECONDS);
      setGeneral([]);
    } else {
      setGeneral(response.errors?.map((e) => e.message) ?? ['We could not send a new code yet.']);
    }
  }

  const { errors, isValid, isSubmitting } = form.formState;
  return (
    <>
      <span
        aria-hidden
        className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary"
      >
        <MarkEmailReadRounded />
      </span>
      <AuthHeading
        title="Check your inbox"
        lede={
          <>
            We sent a confirmation code to{' '}
            <strong className="text-text">{email ?? 'your email address'}</strong>. Enter it below
            to finish setting up your account.
          </>
        }
      />
      <FormAlert messages={general} />
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        <TextField
          label="Confirmation code"
          placeholder="ABCD-EFGH"
          autoComplete="one-time-code"
          autoFocus
          {...form.register('code')}
          error={!!errors.code}
          helperText={errors.code?.message}
          slotProps={{
            htmlInput: { className: 'font-mono uppercase tracking-[0.2em]', maxLength: 9 },
          }}
        />
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          Confirm email
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-text-muted">
        Didn&apos;t get it? Check spam, or{' '}
        <button
          type="button"
          onClick={resend}
          disabled={cooldown > 0 || resending}
          className="font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline"
        >
          {cooldown > 0 ? `send a new code in ${cooldown}s` : 'send a new code'}
        </button>
        .
      </p>
    </>
  );
}

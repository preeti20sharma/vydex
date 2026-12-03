import { zodResolver } from '@hookform/resolvers/zod';
import PhonelinkLockRounded from '@mui/icons-material/PhonelinkLockRounded';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';

import { FormAlert } from '../components/FormAlert';
import { authApi } from '../lib/auth';
import { AuthHeading } from './AuthLayout';
import { mfaCodeSchema } from './schemas';
import { useAuthSubmit } from './useAuthSubmit';

/** Second step of sign-in for accounts with two-factor authentication. */
export function TwoFactorPage() {
  const [recovery, setRecovery] = useState(false);
  const form = useForm<{ code: string }, unknown, { code: string }>({
    resolver: zodResolver(mfaCodeSchema),
    mode: 'onChange',
    defaultValues: { code: '' },
  });
  const { handle, general } = useAuthSubmit(form.setError);
  const { errors, isValid, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ code }) => {
    const response = await authApi.mfaAuthenticate(code);
    if (response.status === 409) {
      // No sign-in in progress any more (timed out): start again.
      await handle({
        status: 400,
        errors: [{ code: 'expired', message: 'Your sign-in timed out. Sign in again.' }],
      });
      return;
    }
    await handle(response);
  });

  return (
    <>
      <span
        aria-hidden
        className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary"
      >
        <PhonelinkLockRounded />
      </span>
      <AuthHeading
        title="Two-factor authentication"
        lede={
          recovery
            ? 'Enter one of the recovery codes you saved when you turned on two-factor authentication. Each code works once.'
            : 'Enter the 6-digit code from your authenticator app.'
        }
      />
      <FormAlert messages={general} />
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        <TextField
          key={recovery ? 'recovery' : 'totp'}
          label={recovery ? 'Recovery code' : 'Authentication code'}
          autoComplete="one-time-code"
          autoFocus
          {...form.register('code')}
          error={!!errors.code}
          helperText={errors.code?.message}
          slotProps={{
            htmlInput: {
              inputMode: recovery ? 'text' : 'numeric',
              className: 'font-mono tracking-[0.2em]',
            },
          }}
        />
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          Verify
        </Button>
      </form>
      <div className="mt-6 flex justify-between text-sm">
        <button
          type="button"
          className="font-semibold text-primary hover:underline"
          onClick={() => {
            setRecovery((r) => !r);
            form.reset({ code: '' });
          }}
        >
          {recovery ? 'Use your authenticator app' : 'Use a recovery code'}
        </button>
        <Link to="/auth/login" className="text-text-muted hover:underline">
          Back to sign in
        </Link>
      </div>
    </>
  );
}

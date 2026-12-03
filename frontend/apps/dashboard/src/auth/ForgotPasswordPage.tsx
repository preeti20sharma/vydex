import { zodResolver } from '@hookform/resolvers/zod';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';

import { ButtonLink } from '../components/ButtonLink';
import { FormAlert } from '../components/FormAlert';
import { authApi, splitErrors } from '../lib/auth';
import { AuthHeading } from './AuthLayout';
import { forgotSchema } from './schemas';

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [general, setGeneral] = useState<string[]>([]);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(forgotSchema),
    mode: 'onChange',
    defaultValues: { email: '' },
  });
  const { errors, isValid, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ email }) => {
    const response = await authApi.requestPasswordReset(email);
    if (response.status === 200) {
      setSentTo(email);
      return;
    }
    const { fields, general: messages } = splitErrors(response.errors);
    if (fields.email) form.setError('email', { message: fields.email });
    setGeneral(
      messages.length ? messages : fields.email ? [] : ['Something went wrong. Please try again.'],
    );
  });

  if (sentTo) {
    return (
      <>
        <AuthHeading
          title="Check your inbox"
          lede={
            <>
              If <strong className="text-text">{sentTo}</strong> has an account, we have sent it a
              link to choose a new password. The link works for 3 days.
            </>
          }
        />
        <ButtonLink to="/auth/login" variant="outline" fullWidth>
          Back to sign in
        </ButtonLink>
      </>
    );
  }

  return (
    <>
      <AuthHeading
        title="Reset your password"
        lede="Enter the email you sign in with and we will send you a reset link."
      />
      <FormAlert messages={general} />
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        <TextField
          label="Work email"
          type="email"
          autoComplete="email"
          autoFocus
          {...form.register('email')}
          error={!!errors.email}
          helperText={errors.email?.message}
        />
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-sm">
        <Link to="/auth/login" className="font-semibold text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

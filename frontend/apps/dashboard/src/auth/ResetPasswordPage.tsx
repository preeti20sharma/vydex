import { zodResolver } from '@hookform/resolvers/zod';
import { Button, SkeletonText, useToast } from '@vaultstream/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';

import { ButtonLink } from '../components/ButtonLink';
import { FormAlert } from '../components/FormAlert';
import { PasswordField } from '../components/PasswordField';
import { authApi, splitErrors } from '../lib/auth';
import { AuthHeading } from './AuthLayout';
import { newPasswordSchema, PASSWORD_MIN } from './schemas';

export function ResetPasswordPage() {
  const { key = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [general, setGeneral] = useState<string[]>([]);
  const check = useQuery({
    queryKey: ['reset-key', key],
    queryFn: () => authApi.checkResetKey(key),
    retry: false,
    staleTime: Infinity,
  });
  const form = useForm<{ password: string; confirm: string }>({
    resolver: zodResolver(newPasswordSchema),
    mode: 'onChange',
    defaultValues: { password: '', confirm: '' },
  });
  const { errors, isValid, isSubmitting } = form.formState;

  if (check.isPending) return <SkeletonText lines={4} />;
  if (check.data?.status !== 200) {
    return (
      <>
        <AuthHeading
          title="This link has expired"
          lede="Reset links work once and for 3 days. Ask for a new one and use the latest email."
        />
        <ButtonLink to="/auth/forgot-password" fullWidth size="lg">
          Send a new link
        </ButtonLink>
      </>
    );
  }

  const onSubmit = form.handleSubmit(async ({ password }) => {
    const response = await authApi.resetPassword(key, password);
    // 401 means "done, now sign in": the reset does not sign you in by itself.
    if (response.status === 200 || response.status === 401) {
      toast.success('Password changed. Sign in with your new password.');
      navigate('/auth/login', { replace: true });
      return;
    }
    const { fields, general: messages } = splitErrors(response.errors);
    if (fields.password) form.setError('password', { message: fields.password });
    setGeneral(fields.key ? [fields.key] : messages);
  });

  return (
    <>
      <AuthHeading
        title="Choose a new password"
        lede={`Use at least ${PASSWORD_MIN} characters.`}
      />
      <FormAlert messages={general} />
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        <PasswordField
          label="New password"
          autoComplete="new-password"
          autoFocus
          {...form.register('password', { deps: ['confirm'] })}
          error={!!errors.password}
          helperText={errors.password?.message}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          {...form.register('confirm')}
          error={!!errors.confirm}
          helperText={errors.confirm?.message}
        />
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          Change password
        </Button>
      </form>
    </>
  );
}

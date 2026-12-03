import { zodResolver } from '@hookform/resolvers/zod';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';

import { FormAlert } from '../components/FormAlert';
import { PasswordField } from '../components/PasswordField';
import { authApi } from '../lib/auth';
import { AuthHeading } from './AuthLayout';
import { loginSchema, type LoginInput } from './schemas';
import { SocialButtons } from './SocialButtons';
import { useAuthSubmit } from './useAuthSubmit';

const SOCIAL_ERRORS: Record<string, string> = {
  cancelled: 'Sign-in with your provider was cancelled.',
  denied: 'Your provider did not allow the sign-in.',
};

export function LoginPage() {
  const [params] = useSearchParams();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    mode: 'onChange',
    defaultValues: { email: params.get('email') ?? '', password: '' },
  });
  const { handle, general } = useAuthSubmit(form.setError);
  const { errors, isValid, isSubmitting } = form.formState;
  const socialError = params.get('error');

  const onSubmit = form.handleSubmit(async (values) => {
    const response = await authApi.login(values.email, values.password);
    await handle(response, { email: values.email });
  });

  return (
    <>
      <AuthHeading title="Sign in" lede="Welcome back. Sign in to manage your videos." />
      <FormAlert
        messages={[
          ...(socialError
            ? [SOCIAL_ERRORS[socialError] ?? 'We could not sign you in with that provider.']
            : []),
          ...general,
        ]}
      />
      <SocialButtons />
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
        <PasswordField
          label="Password"
          autoComplete="current-password"
          {...form.register('password')}
          error={!!errors.password}
          helperText={errors.password?.message}
        />
        <div className="-mt-1 flex justify-end">
          <Link
            to="/auth/forgot-password"
            className="text-sm font-semibold text-primary hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-text-muted">
        New here?{' '}
        <Link to="/auth/signup" className="font-semibold text-primary hover:underline">
          Start a free trial
        </Link>
      </p>
    </>
  );
}

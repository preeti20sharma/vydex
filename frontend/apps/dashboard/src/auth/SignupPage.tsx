import { zodResolver } from '@hookform/resolvers/zod';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { Controller, useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';

import { FormAlert } from '../components/FormAlert';
import { PasswordField } from '../components/PasswordField';
import { authApi } from '../lib/auth';
import { SITE_URL } from '../lib/links';
import { AuthHeading } from './AuthLayout';
import { PASSWORD_MIN, signupSchema, type SignupInput } from './schemas';
import { SocialButtons } from './SocialButtons';
import { useAuthSubmit } from './useAuthSubmit';

export function SignupPage() {
  const [params] = useSearchParams();
  const invitedTo = params.get('org');
  const form = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      email: params.get('email') ?? '',
      password: '',
      confirm: '',
      terms: false,
    },
  });
  const { handle, general } = useAuthSubmit(form.setError);
  const { errors, isValid, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ name, email, password, terms }) => {
    const response = await authApi.signup({ name, email, password, terms });
    await handle(response, { email });
  });

  return (
    <>
      <AuthHeading
        title={invitedTo ? `Join ${invitedTo}` : 'Start your free trial'}
        lede={
          invitedTo
            ? 'Create your account to accept the invitation.'
            : '30 days, every feature except FairPlay, no card required.'
        }
      />
      <FormAlert messages={general} />
      {invitedTo ? null : <SocialButtons dividerLabel="or sign up with email" />}
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        <TextField
          label="Full name"
          autoComplete="name"
          autoFocus
          {...form.register('name')}
          error={!!errors.name}
          helperText={errors.name?.message}
        />
        <TextField
          label="Work email"
          type="email"
          autoComplete="email"
          {...form.register('email')}
          error={!!errors.email}
          helperText={errors.email?.message}
          slotProps={{ htmlInput: { readOnly: !!invitedTo && !!params.get('email') } }}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          {...form.register('password', { deps: ['confirm'] })}
          error={!!errors.password}
          helperText={errors.password?.message ?? `At least ${PASSWORD_MIN} characters.`}
        />
        <PasswordField
          label="Confirm password"
          autoComplete="new-password"
          {...form.register('confirm')}
          error={!!errors.confirm}
          helperText={errors.confirm?.message}
        />
        <div>
          <Controller
            control={form.control}
            name="terms"
            render={({ field }) => (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    onBlur={field.onBlur}
                    inputRef={field.ref}
                  />
                }
                label={
                  <span className="text-sm">
                    I agree to the{' '}
                    <a
                      href={`${SITE_URL}/legal/terms/`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-primary hover:underline"
                    >
                      terms
                    </a>{' '}
                    and{' '}
                    <a
                      href={`${SITE_URL}/legal/privacy/`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-primary hover:underline"
                    >
                      privacy policy
                    </a>
                    .
                  </span>
                }
              />
            )}
          />
          {errors.terms ? <FormHelperText error>{errors.terms.message}</FormHelperText> : null}
        </div>
        <Button type="submit" size="lg" fullWidth disabled={!isValid} loading={isSubmitting}>
          {invitedTo ? 'Create account and join' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-text-muted">
        Already have an account?{' '}
        <Link
          to={`/auth/login${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
          className="font-semibold text-primary hover:underline"
        >
          Sign in
        </Link>
      </p>
    </>
  );
}

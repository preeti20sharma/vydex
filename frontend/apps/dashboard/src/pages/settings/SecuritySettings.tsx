import { zodResolver } from '@hookform/resolvers/zod';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import PhonelinkLockRounded from '@mui/icons-material/PhonelinkLockRounded';
import TextField from '@mui/material/TextField';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  SkeletonText,
  brand,
  copyText,
  useToast,
} from '@vaultstream/ui';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { PASSWORD_MIN } from '../../auth/schemas';
import { FormAlert } from '../../components/FormAlert';
import { PasswordField } from '../../components/PasswordField';
import { useReauth } from '../../components/ReauthDialog';
import { authApi, splitErrors, type AuthResponse, type Authenticator } from '../../lib/auth';
import { keys, queryClient, useSession } from '../../lib/queries';

// ----------------------------------------------------------------------------- password

const passwordSchema = z
  .object({
    current: z.string(),
    password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords do not match.',
  });
type PasswordInput = z.infer<typeof passwordSchema>;

function PasswordCard() {
  const toast = useToast();
  const session = useSession();
  const hasPassword = session.data?.response.data?.user?.has_usable_password ?? true;
  const [general, setGeneral] = useState<string[]>([]);
  const form = useForm<PasswordInput>({
    resolver: zodResolver(passwordSchema),
    mode: 'onChange',
    defaultValues: { current: '', password: '', confirm: '' },
  });
  const { errors, isValid, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ current, password }) => {
    setGeneral([]);
    const response = await authApi.changePassword(current, password);
    if (response.status === 200) {
      toast.success(
        hasPassword
          ? 'Password changed.'
          : 'Password set. You can now sign in with your email too.',
      );
      form.reset();
      await queryClient.invalidateQueries({ queryKey: keys.session });
      return;
    }
    const { fields, general: messages } = splitErrors(response.errors);
    if (fields.current_password) form.setError('current', { message: fields.current_password });
    if (fields.new_password) form.setError('password', { message: fields.new_password });
    setGeneral(messages);
  });

  return (
    <Card>
      <CardHeader
        title="Password"
        description={
          hasPassword
            ? 'Change the password you sign in with.'
            : 'You sign in with Google or Microsoft. Set a password to sign in with your email as well.'
        }
      />
      <form noValidate onSubmit={onSubmit} className="grid max-w-lg gap-4">
        <FormAlert messages={general} />
        {hasPassword ? (
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            {...form.register('current')}
            error={!!errors.current}
            helperText={errors.current?.message}
          />
        ) : null}
        <PasswordField
          label="New password"
          autoComplete="new-password"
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
        <div>
          <Button type="submit" disabled={!isValid} loading={isSubmitting}>
            {hasPassword ? 'Change password' : 'Set password'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ----------------------------------------------------------------------------- two-factor

function RecoveryCodes({ codes }: { codes: string[] }) {
  const toast = useToast();
  const text = codes.join('\n');
  function download() {
    const blob = new Blob([`${brand.name} recovery codes\n\n${text}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${brand.name.toLowerCase()}-recovery-codes.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div>
      <ul
        aria-label="Recovery codes"
        className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-bg p-4 font-mono text-sm"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          startIcon={<ContentCopyRounded fontSize="small" />}
          onClick={() => void copyText(text).then(() => toast.success('Copied.'))}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="outline"
          startIcon={<DownloadRounded fontSize="small" />}
          onClick={download}
        >
          Download
        </Button>
      </div>
    </div>
  );
}

const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});

function TotpSetupDialog({
  open,
  onClose,
  run,
}: {
  open: boolean;
  onClose: () => void;
  run: (a: () => Promise<AuthResponse>) => Promise<AuthResponse>;
}) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [general, setGeneral] = useState<string[]>([]);
  const setup = useQuery({
    queryKey: ['totp-setup'],
    queryFn: authApi.totp,
    enabled: open && !codes,
    staleTime: Infinity,
    gcTime: 0,
  });
  const form = useForm<{ code: string }>({
    resolver: zodResolver(codeSchema),
    mode: 'onChange',
    defaultValues: { code: '' },
  });
  const secret = setup.data?.meta?.secret;
  const url = setup.data?.meta?.totp_url;

  const onSubmit = form.handleSubmit(async ({ code }) => {
    setGeneral([]);
    const response = await run(() => authApi.activateTotp(code));
    if (response.status === 499) return;
    if (response.status !== 200) {
      const { fields, general: messages } = splitErrors(response.errors);
      if (fields.code) form.setError('code', { message: fields.code });
      setGeneral(messages);
      return;
    }
    const recovery = await authApi.recoveryCodes();
    setCodes(recovery.data?.unused_codes ?? []);
    await queryClient.invalidateQueries({ queryKey: keys.authenticators });
  });

  function close() {
    setCodes(null);
    form.reset();
    setGeneral([]);
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={codes ? 'Save your recovery codes' : 'Set up two-factor authentication'}
      description={
        codes
          ? 'If you lose your phone, each of these codes signs you in once. Store them somewhere safe: this is the only time they are shown without confirming your password.'
          : 'Scan the QR code with an authenticator app such as Google Authenticator, 1Password or Authy, then enter the 6-digit code it shows.'
      }
      maxWidth="sm"
      actions={codes ? <Button onClick={close}>Done</Button> : undefined}
    >
      {codes ? (
        <RecoveryCodes codes={codes} />
      ) : setup.isPending || !secret || !url ? (
        <SkeletonText lines={5} />
      ) : (
        <form
          noValidate
          onSubmit={onSubmit}
          className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start"
        >
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={url} size={160} title="QR code for your authenticator app" />
          </div>
          <div className="grid gap-4">
            <FormAlert messages={general} />
            <div>
              <p className="text-sm text-text-muted">Can&apos;t scan? Enter this key instead:</p>
              <code className="mt-1 block break-all rounded-lg bg-bg px-3 py-2 font-mono text-sm text-text">
                {secret}
              </code>
            </div>
            <TextField
              label="6-digit code"
              autoComplete="one-time-code"
              {...form.register('code')}
              error={!!form.formState.errors.code}
              helperText={form.formState.errors.code?.message}
              slotProps={{
                htmlInput: {
                  inputMode: 'numeric',
                  maxLength: 6,
                  className: 'font-mono tracking-[0.3em]',
                },
              }}
            />
            <Button
              type="submit"
              disabled={!form.formState.isValid}
              loading={form.formState.isSubmitting}
            >
              Turn on two-factor
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function TwoFactorCard() {
  const toast = useToast();
  const { run, dialog } = useReauth();
  const [setupOpen, setSetupOpen] = useState(false);
  const [shownCodes, setShownCodes] = useState<string[] | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const authenticators = useQuery({
    queryKey: keys.authenticators,
    queryFn: async () => (await authApi.authenticators()).data ?? [],
  });
  const list: Authenticator[] = Array.isArray(authenticators.data) ? authenticators.data : [];
  const totp = list.find((a) => a.type === 'totp');
  const recovery = list.find((a) => a.type === 'recovery_codes');

  async function showCodes(regenerate: boolean) {
    setBusy(true);
    if (regenerate) {
      const r = await run(authApi.regenerateRecoveryCodes);
      if (r.status !== 200) {
        setBusy(false);
        if (r.status !== 499) toast.error('Could not create new codes.');
        return;
      }
    }
    const response = await run(authApi.recoveryCodes);
    setBusy(false);
    if (response.status === 200)
      setShownCodes((response.data as { unused_codes?: string[] } | undefined)?.unused_codes ?? []);
    else if (response.status !== 499) toast.error('Could not load your recovery codes.');
    await queryClient.invalidateQueries({ queryKey: keys.authenticators });
  }

  async function turnOff() {
    setBusy(true);
    const response = await run(authApi.deactivateTotp);
    setBusy(false);
    setConfirmOff(false);
    if (response.status === 200) {
      toast.success('Two-factor authentication is off.');
      setShownCodes(null);
      await queryClient.invalidateQueries({ queryKey: keys.authenticators });
    } else if (response.status !== 499) {
      toast.error(response.errors?.[0]?.message ?? 'Could not turn it off.');
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Two-factor authentication
            {authenticators.isSuccess ? (
              <Badge tone={totp ? 'success' : 'neutral'} label={totp ? 'On' : 'Off'} />
            ) : null}
          </span>
        }
        description="Ask for a code from your phone as well as your password when you sign in."
      />
      {authenticators.isPending ? (
        <SkeletonText lines={2} />
      ) : totp ? (
        <div className="grid gap-4">
          <p className="text-sm text-text-muted">
            Authenticator app added on {new Date(totp.created_at * 1000).toLocaleDateString()}.
            {recovery
              ? ` ${recovery.unused_code_count ?? 0} of ${recovery.total_code_count ?? 0} recovery codes unused.`
              : ''}
          </p>
          {shownCodes ? <RecoveryCodes codes={shownCodes} /> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={busy}
              onClick={() => void showCodes(false)}
            >
              Show recovery codes
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void showCodes(true)}
            >
              Generate new codes
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger-strong"
              disabled={busy}
              onClick={() => setConfirmOff(true)}
            >
              Turn off
            </Button>
          </div>
        </div>
      ) : (
        <Button startIcon={<PhonelinkLockRounded />} onClick={() => setSetupOpen(true)}>
          Set up two-factor
        </Button>
      )}
      <TotpSetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} run={run} />
      <Dialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        title="Turn off two-factor authentication?"
        description="Your account will be protected by your password alone, and your recovery codes stop working."
        maxWidth="xs"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmOff(false)}>
              Keep it on
            </Button>
            <Button variant="destructive" loading={busy} onClick={() => void turnOff()}>
              Turn off
            </Button>
          </>
        }
      />
      {dialog}
    </Card>
  );
}

export function SecuritySettings() {
  return (
    <div className="grid gap-6">
      <TwoFactorCard />
      <PasswordCard />
    </div>
  );
}

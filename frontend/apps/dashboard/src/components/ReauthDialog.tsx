import TextField from '@mui/material/TextField';
import { Button, Dialog } from '@vaultstream/ui';
import { useCallback, useRef, useState, type ReactNode } from 'react';

import { authApi, authRequest, nextAuthStep, type AuthResponse } from '../lib/auth';
import { FormAlert } from './FormAlert';
import { PasswordField } from './PasswordField';

type Action = () => Promise<AuthResponse>;

/**
 * Sensitive account changes (two-factor, recovery codes) need a recent sign-in. allauth answers
 * those with a 401 "reauthenticate" flow; this hook asks for the password (or an authenticator
 * code) and retries the action once.
 */
export function useReauth(): { run: (action: Action) => Promise<AuthResponse>; dialog: ReactNode } {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'password' | 'mfa'>('password');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ action: Action; resolve: (r: AuthResponse) => void } | null>(null);

  const run = useCallback(async (action: Action) => {
    const first = await action();
    if (nextAuthStep(first) !== 'reauthenticate') return first;
    const flows = first.data?.flows ?? [];
    setMode(flows.some((f) => f.id === 'reauthenticate') ? 'password' : 'mfa');
    setValue('');
    setError([]);
    setOpen(true);
    return new Promise<AuthResponse>((resolve) => {
      pending.current = { action, resolve };
    });
  }, []);

  async function confirm() {
    setBusy(true);
    const response =
      mode === 'password'
        ? await authApi.reauthenticate(value)
        : await authRequest('POST', '/auth/2fa/reauthenticate', { code: value });
    if (response.status !== 200) {
      setBusy(false);
      setError(response.errors?.map((e) => e.message) ?? ['That did not work. Try again.']);
      return;
    }
    const retried = await pending.current!.action();
    setBusy(false);
    setOpen(false);
    pending.current!.resolve(retried);
    pending.current = null;
  }

  function cancel() {
    setOpen(false);
    pending.current?.resolve({
      status: 499,
      errors: [{ code: 'cancelled', message: 'Cancelled.' }],
    });
    pending.current = null;
  }

  const dialog = (
    <Dialog
      open={open}
      onClose={cancel}
      title="Confirm it's you"
      description="For your security, confirm your identity before changing this setting."
      maxWidth="xs"
      actions={
        <>
          <Button variant="ghost" onClick={cancel}>
            Cancel
          </Button>
          <Button onClick={confirm} loading={busy} disabled={!value}>
            Confirm
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (value) void confirm();
        }}
      >
        <FormAlert messages={error} />
        {mode === 'password' ? (
          <PasswordField
            label="Password"
            autoFocus
            fullWidth
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : (
          <TextField
            label="Authentication code"
            autoFocus
            fullWidth
            value={value}
            onChange={(e) => setValue(e.target.value.trim())}
            slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code' } }}
          />
        )}
      </form>
    </Dialog>
  );

  return { run, dialog };
}

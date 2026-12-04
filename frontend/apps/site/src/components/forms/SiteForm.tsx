'use client';

import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Button } from '@vaultstream/ui';
import { useState, type FormEvent } from 'react';

import { site } from '@/content/site';
import { isEmail, submitForm, type FieldErrors } from '@/lib/forms';

import { Turnstile } from './Turnstile';

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'url' | 'tel' | 'textarea' | 'select';
  required?: boolean;
  autoComplete?: string;
  options?: { value: string; label: string }[];
  maxLength?: number;
  half?: boolean;
  helperText?: string;
}

/**
 * Accessible form posting JSON to the API with a Turnstile token. Validates required fields and
 * email addresses before sending, then shows the server's field errors next to each field.
 */
export function SiteForm({
  endpoint,
  fields,
  submitLabel,
  successTitle,
  successBody,
  initial = {},
}: {
  endpoint: string;
  fields: FieldDef[];
  submitLabel: string;
  successTitle: string;
  successBody: string;
  initial?: Record<string, string>;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.name,
        initial[f.name] ?? (f.type === 'select' ? (f.options?.[0]?.value ?? '') : ''),
      ]),
    ),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const validate = (): FieldErrors => {
    const e: FieldErrors = {};
    for (const f of fields) {
      const v = values[f.name]?.trim() ?? '';
      if (f.required && !v) e[f.name] = `Enter ${f.label.toLowerCase()}.`;
      else if (f.type === 'email' && v && !isEmail(v))
        e[f.name] = 'Enter an email address like name@example.com.';
      else if (f.type === 'url' && v && !/^https?:\/\/\S+\.\S+/.test(v))
        e[f.name] = 'Enter a full address starting with https://';
    }
    return e;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      const first = fields.find((f) => e[f.name]);
      if (first) document.getElementById(`field-${first.name}`)?.focus();
      return;
    }
    if (!token) {
      setFormError('Please complete the security check above the button.');
      return;
    }
    setBusy(true);
    const page = typeof window !== 'undefined' ? window.location.pathname : '';
    const result = await submitForm(`${site.apiUrl}${endpoint}`, {
      ...values,
      turnstileToken: token,
      page,
    });
    setBusy(false);
    if (result.ok) {
      setDone(true);
      return;
    }
    setErrors(result.fieldErrors);
    setFormError(result.message);
    setResetKey((k) => k + 1);
  };

  if (done) {
    return (
      <div
        role="status"
        className="flex flex-col items-start gap-3 rounded-card border border-border bg-card p-8 shadow-card"
      >
        <CheckCircleRounded className="text-success-strong" fontSize="large" aria-hidden />
        <h2 className="font-heading text-h3 font-bold text-text">{successTitle}</h2>
        <p className="text-text-muted">{successBody}</p>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="grid gap-5 rounded-card border border-border bg-card p-6 shadow-card sm:grid-cols-2 md:p-8"
    >
      {fields.map((f) => (
        <TextField
          key={f.name}
          id={`field-${f.name}`}
          name={f.name}
          label={f.label}
          type={f.type === 'textarea' || f.type === 'select' ? undefined : (f.type ?? 'text')}
          select={f.type === 'select'}
          multiline={f.type === 'textarea'}
          minRows={f.type === 'textarea' ? 5 : undefined}
          required={f.required}
          autoComplete={f.autoComplete}
          value={values[f.name] ?? ''}
          onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
          error={Boolean(errors[f.name])}
          helperText={errors[f.name] ?? f.helperText}
          slotProps={{
            htmlInput: { maxLength: f.maxLength ?? (f.type === 'textarea' ? 4000 : 200) },
          }}
          className={f.half ? '' : 'sm:col-span-2'}
        >
          {f.type === 'select'
            ? f.options?.map((o) => (
                <MenuItem key={o.value} value={o.value}>
                  {o.label}
                </MenuItem>
              ))
            : null}
        </TextField>
      ))}
      <div className="sm:col-span-2">
        <Turnstile siteKey={site.turnstileSiteKey} onToken={setToken} resetKey={resetKey} />
      </div>
      {formError ? (
        <Alert severity="error" className="sm:col-span-2" role="alert">
          {formError}
        </Alert>
      ) : null}
      <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-text-muted">
          We use your details only to reply. See our{' '}
          <a href="/legal/privacy/" className="text-primary underline">
            privacy policy
          </a>
          .
        </p>
        <Button type="submit" size="lg" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

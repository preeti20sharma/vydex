/**
 * Scoring and enforcement settings: thresholds, rule weights, sharing limits, auto-block and the
 * concurrent-session limit. A security change, so it saves explicitly.
 */
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import {
  Button,
  Card,
  CardHeader,
  ErrorState,
  SkeletonText,
  Tooltip,
  useToast,
} from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import { usePiracySettings, useSavePiracySettings, type PiracySettings } from '../../lib/analytics';
import {
  NUMBER_FIELDS,
  serverErrors,
  toForm,
  toInput,
  validateSettings,
  type NumberField,
  type SettingsErrors,
  type SettingsForm,
} from './helpers';

function NumberInput({
  name,
  form,
  errors,
  disabled,
  onChange,
  helperText,
}: {
  name: NumberField;
  form: SettingsForm;
  errors: SettingsErrors;
  disabled: boolean;
  onChange: (name: NumberField, value: string) => void;
  helperText?: string;
}) {
  const field = NUMBER_FIELDS[name];
  return (
    <TextField
      size="small"
      type="number"
      name={name}
      label={field.label}
      value={form.numbers[name]}
      disabled={disabled}
      onChange={(e) => onChange(name, e.target.value)}
      error={!!errors[name]}
      helperText={errors[name] ?? helperText}
      slotProps={{ htmlInput: { min: field.min, max: field.max, step: 1, inputMode: 'numeric' } }}
    />
  );
}

function SettingsEditor({ settings, canManage }: { settings: PiracySettings; canManage: boolean }) {
  const toast = useToast();
  const save = useSavePiracySettings();
  const [form, setForm] = useState<SettingsForm>(() => toForm(settings));
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [general, setGeneral] = useState<string | null>(null);
  useEffect(() => setForm(toForm(settings)), [settings]);
  const disabled = !canManage;
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(settings));

  const setNumber = (name: NumberField, value: string) => {
    setForm((f) => ({ ...f, numbers: { ...f.numbers, [name]: value } }));
    setErrors(({ [name]: _gone, ...rest }) => rest);
  };
  const setWeight = (code: string, value: string) => {
    setForm((f) => ({ ...f, weights: { ...f.weights, [code]: value } }));
    setErrors(({ [`weight.${code}`]: _gone, ...rest }) => rest);
  };

  const submit = () => {
    setGeneral(null);
    const found = validateSettings(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    save.mutate(toInput(form), {
      onSuccess: () => toast.success('Piracy rules saved.'),
      onError: (error) => {
        const mapped = serverErrors(error, form);
        setErrors(mapped.fields);
        setGeneral(mapped.general ?? (Object.keys(mapped.fields).length ? null : error.message));
      },
    });
  };

  return (
    <form
      className="grid gap-6"
      noValidate
      aria-label="Piracy rules"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {!canManage ? (
        <Alert severity="info">
          You can see these settings. Ask an owner or admin to change them.
        </Alert>
      ) : null}
      {general ? <Alert severity="error">{general}</Alert> : null}

      <Card padding="md">
        <CardHeader
          title="Priority thresholds"
          description="A viewer’s severity score is the sum of their findings’ weights over 30 days, each rule counted at most 3 times. These scores turn it into a priority."
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {(['low_threshold', 'medium_threshold', 'high_threshold'] as const).map((name) => (
            <NumberInput
              key={name}
              name={name}
              form={form}
              errors={errors}
              disabled={disabled}
              onChange={setNumber}
            />
          ))}
        </div>
      </Card>

      <Card padding="md">
        <CardHeader
          title="Rule weights"
          description="How much each finding adds to the score. 0 records the finding without scoring it."
        />
        <ul className="m-0 grid list-none gap-3 p-0">
          {settings.rules.map((rule) => {
            const key = `weight.${rule.code}`;
            const changed = form.weights[rule.code] !== String(rule.default_weight);
            return (
              <li
                key={rule.code}
                className="grid items-start gap-3 border-b border-border pb-3 last:border-0 sm:grid-cols-[minmax(0,1fr)_9rem_2.5rem]"
              >
                <span className="grid">
                  <span className="text-sm font-semibold text-text">{rule.label}</span>
                  <span className="text-xs text-text-muted">{rule.description}</span>
                </span>
                <TextField
                  size="small"
                  type="number"
                  label="Weight"
                  value={form.weights[rule.code] ?? ''}
                  disabled={disabled}
                  onChange={(e) => setWeight(rule.code, e.target.value)}
                  error={!!errors[key]}
                  helperText={errors[key] ?? `Default ${rule.default_weight}`}
                  slotProps={{
                    htmlInput: {
                      min: 0,
                      max: 1000,
                      'aria-label': `Weight for ${rule.label}`,
                    },
                  }}
                />
                {canManage && changed ? (
                  <Tooltip title="Back to the default">
                    <IconButton
                      size="small"
                      aria-label={`Reset ${rule.label} to its default weight`}
                      onClick={() => setWeight(rule.code, String(rule.default_weight))}
                    >
                      <RestartAltRounded fontSize="small" />
                    </IconButton>
                  </Tooltip>
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card padding="md">
        <CardHeader
          title="Account sharing limits"
          description="A userId that goes over one of these is flagged as a shared login."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            ['sharing_sessions', 'sharing_ips', 'sharing_countries', 'license_failures'] as const
          ).map((name) => (
            <NumberInput
              key={name}
              name={name}
              form={form}
              errors={errors}
              disabled={disabled}
              onChange={setNumber}
            />
          ))}
        </div>
      </Card>

      <Card padding="md">
        <CardHeader
          title="Enforcement"
          description="Findings only score viewers until you turn these on."
        />
        <div className="grid gap-5">
          <div className="grid gap-3">
            <FormControlLabel
              control={
                <Switch
                  checked={form.auto_block}
                  disabled={disabled}
                  onChange={(e) => setForm((f) => ({ ...f, auto_block: e.target.checked }))}
                />
              }
              label="Auto-block viewers who reach a priority"
            />
            {form.auto_block ? (
              <div className="grid gap-4 pl-1 sm:grid-cols-3">
                <TextField
                  select
                  size="small"
                  label="Block from"
                  value={form.auto_block_priority}
                  disabled={disabled}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      auto_block_priority: e.target.value as SettingsForm['auto_block_priority'],
                    }))
                  }
                >
                  <MenuItem value="medium">Medium priority</MenuItem>
                  <MenuItem value="high">High priority</MenuItem>
                </TextField>
                <NumberInput
                  name="auto_block_hours"
                  form={form}
                  errors={errors}
                  disabled={disabled}
                  onChange={setNumber}
                  helperText="0 blocks until someone unblocks."
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={form.auto_block_ip}
                      disabled={disabled}
                      onChange={(e) => setForm((f) => ({ ...f, auto_block_ip: e.target.checked }))}
                    />
                  }
                  label="Also block their latest IP"
                />
              </div>
            ) : null}
          </div>
          <TextField
            size="small"
            type="number"
            name="concurrent_limit"
            label="Concurrent-session limit per userId"
            className="max-w-sm"
            value={form.concurrent_limit}
            disabled={disabled}
            onChange={(e) => {
              const value = e.target.value;
              setForm((f) => ({ ...f, concurrent_limit: value }));
              setErrors(({ concurrent_limit: _gone, ...rest }) => rest);
            }}
            error={!!errors.concurrent_limit}
            helperText={
              errors.concurrent_limit ??
              'Refuse a new device while the userId already plays on this many. Empty: no limit.'
            }
            slotProps={{ htmlInput: { min: 1, max: 100 } }}
          />
        </div>
      </Card>

      {canManage ? (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            disabled={!dirty || save.isPending}
            onClick={() => {
              setForm(toForm(settings));
              setErrors({});
              setGeneral(null);
            }}
          >
            Discard changes
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!dirty}>
            Save rules
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function RulesTab({ canManage }: { canManage: boolean }) {
  const settings = usePiracySettings();
  if (settings.isPending) return <SkeletonText lines={10} />;
  if (settings.isError || !settings.data)
    return (
      <ErrorState description={settings.error?.message} onRetry={() => void settings.refetch()} />
    );
  return <SettingsEditor settings={settings.data} canManage={canManage} />;
}

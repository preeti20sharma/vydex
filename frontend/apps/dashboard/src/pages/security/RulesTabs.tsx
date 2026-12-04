/** Account-wide domain whitelist, and country and IP rules. Both save explicitly. */
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { Button, Card, CardHeader, SegmentedControl, useToast } from '@vaultstream/ui';
import { useEffect, useMemo, useState } from 'react';

import { useSaveSecuritySettings, type ListMode, type SecuritySettings } from '../../lib/analytics';
import { ApiError } from '../../lib/api';
import { countries, type Country } from '../../lib/countries';
import { badDomain, badIp, splitLines } from './helpers';

// ----------------------------------------------------------------------------- domains

export function WhitelistTab({ settings }: { settings: SecuritySettings }) {
  const toast = useToast();
  const save = useSaveSecuritySettings();
  const initial = (settings.domains ?? []).join('\n');
  const [text, setText] = useState(initial);
  const [override, setOverride] = useState(!!settings.override_whitelists);
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  useEffect(() => {
    setText((settings.domains ?? []).join('\n'));
    setOverride(!!settings.override_whitelists);
  }, [settings]);
  const domains = splitLines(text);
  const dirty =
    domains.join('\n') !== (settings.domains ?? []).join('\n') ||
    override !== !!settings.override_whitelists;

  const submit = () => {
    setGeneral(null);
    const bad = badDomain(domains);
    if (bad) return setError(`“${bad}” is not a domain like example.com or *.example.com.`);
    if (override && !domains.length)
      return setError('Add at least one domain before overriding video and API whitelists.');
    setError(null);
    save.mutate(
      { domains, override_whitelists: override },
      {
        onSuccess: () => toast.success('Domain whitelist saved.'),
        onError: (e) => {
          if (
            e instanceof ApiError &&
            (e.code === 'domains_required' || e.code === 'invalid_rules')
          )
            setError(e.message);
          else if (e instanceof ApiError && e.details.domains)
            setError(e.details.domains[0] ?? e.message);
          else setGeneral(e.message);
        },
      },
    );
  };

  return (
    <form
      className="grid max-w-3xl gap-6"
      noValidate
      aria-label="Domain whitelist"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Card padding="md">
        <CardHeader
          title="Account domain whitelist"
          description="Websites that may embed your videos. It applies on top of each OTP’s own whitelist, so a page must pass both."
        />
        <div className="grid gap-4">
          {general ? <Alert severity="error">{general}</Alert> : null}
          <TextField
            label="Domains"
            multiline
            minRows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            error={!!error}
            helperText={
              error ??
              'One per line. example.com also matches www.example.com; *.example.com matches its subdomains only. Empty: any website.'
            }
            placeholder={'learn.example.com\n*.example.org'}
            slotProps={{ htmlInput: { spellCheck: false, className: 'font-mono' } }}
          />
          <FormControlLabel
            control={<Switch checked={override} onChange={(e) => setOverride(e.target.checked)} />}
            label={
              <span className="grid">
                <span className="text-sm font-semibold text-text">
                  Override video and API whitelists
                </span>
                <span className="text-xs text-text-muted">
                  Use only this list, ignoring the whitelists set on each OTP, policy or Quick
                  embed.
                </span>
              </span>
            }
          />
          <Alert severity="info">
            A page that can’t be identified (no referrer and no ancestor origin) is refused while
            any domain rule is set, so the whitelist fails closed.
          </Alert>
        </div>
      </Card>
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setText(initial);
            setOverride(!!settings.override_whitelists);
            setError(null);
          }}
        >
          Discard changes
        </Button>
        <Button type="submit" loading={save.isPending} disabled={!dirty}>
          Save whitelist
        </Button>
      </div>
    </form>
  );
}

// ----------------------------------------------------------------------------- countries and IPs

const MODES: { value: ListMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'block', label: 'Block listed' },
  { value: 'allow', label: 'Allow only listed' },
];

export function GeoTab({ settings }: { settings: SecuritySettings }) {
  const toast = useToast();
  const save = useSaveSecuritySettings();
  const all = useMemo(() => countries(), []);
  const [countryMode, setCountryMode] = useState<ListMode>(settings.country_mode ?? 'off');
  const [picked, setPicked] = useState<string[]>(settings.countries ?? []);
  const [ipMode, setIpMode] = useState<ListMode>(settings.ip_mode ?? 'off');
  const [ipText, setIpText] = useState((settings.ips ?? []).join('\n'));
  const [errors, setErrors] = useState<{ countries?: string; ips?: string }>({});
  const [general, setGeneral] = useState<string | null>(null);
  const reset = () => {
    setCountryMode(settings.country_mode ?? 'off');
    setPicked(settings.countries ?? []);
    setIpMode(settings.ip_mode ?? 'off');
    setIpText((settings.ips ?? []).join('\n'));
    setErrors({});
  };
  useEffect(reset, [settings]);
  const ips = splitLines(ipText);
  const dirty =
    countryMode !== (settings.country_mode ?? 'off') ||
    picked.join() !== (settings.countries ?? []).join() ||
    ipMode !== (settings.ip_mode ?? 'off') ||
    ips.join() !== (settings.ips ?? []).join();
  const selected = picked.map((code) => all.find((c) => c.code === code) ?? { code, name: code });

  const submit = () => {
    setGeneral(null);
    const found: typeof errors = {};
    if (countryMode !== 'off' && !picked.length)
      found.countries =
        countryMode === 'allow'
          ? 'Pick at least one country, or every viewer is refused.'
          : 'Pick the countries to block, or turn country rules off.';
    const bad = badIp(ips);
    if (bad) found.ips = `“${bad}” is not an IP address or a range like 203.0.113.0/24.`;
    else if (ipMode !== 'off' && !ips.length)
      found.ips = 'Add at least one address or range, or turn IP rules off.';
    setErrors(found);
    if (Object.keys(found).length) return;
    save.mutate(
      { country_mode: countryMode, countries: picked, ip_mode: ipMode, ips },
      {
        onSuccess: () => toast.success('Country and IP rules saved.'),
        onError: (e) => {
          if (e instanceof ApiError && e.code === 'invalid_rules') {
            setErrors(
              /\bIP|address|range|CIDR/i.test(e.message)
                ? { ips: e.message }
                : { countries: e.message },
            );
          } else if (e instanceof ApiError && (e.details.countries || e.details.ips)) {
            setErrors({ countries: e.details.countries?.[0], ips: e.details.ips?.[0] });
          } else setGeneral(e.message);
        },
      },
    );
  };

  return (
    <form
      className="grid max-w-3xl gap-6"
      noValidate
      aria-label="Country and IP rules"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {general ? <Alert severity="error">{general}</Alert> : null}
      <Card padding="md">
        <CardHeader
          title="Countries"
          description="Applies to every video, on top of each OTP’s own country rules."
        />
        <div className="grid gap-4">
          <SegmentedControl
            size="sm"
            aria-label="Country rule"
            value={countryMode}
            onChange={(value) => {
              setCountryMode(value);
              setErrors((e) => ({ ...e, countries: undefined }));
            }}
            options={MODES}
          />
          {countryMode !== 'off' ? (
            <>
              <Autocomplete<Country, true>
                multiple
                options={all}
                value={selected}
                getOptionLabel={(c) => `${c.name} (${c.code})`}
                isOptionEqualToValue={(a, b) => a.code === b.code}
                onChange={(_e, next) => {
                  setPicked(next.map((c) => c.code));
                  setErrors((e) => ({ ...e, countries: undefined }));
                }}
                filterSelectedOptions
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={countryMode === 'allow' ? 'Allowed countries' : 'Blocked countries'}
                    placeholder="Type a country"
                    error={!!errors.countries}
                    helperText={errors.countries}
                  />
                )}
              />
              <Alert severity="warning">
                Country rules fail closed: a viewer whose country can’t be told (no country header
                from your CDN or load balancer) is refused.
              </Alert>
            </>
          ) : null}
        </div>
      </Card>
      <Card padding="md">
        <CardHeader
          title="IP addresses"
          description="Single addresses or CIDR ranges, IPv4 or IPv6."
        />
        <div className="grid gap-4">
          <SegmentedControl
            size="sm"
            aria-label="IP rule"
            value={ipMode}
            onChange={(value) => {
              setIpMode(value);
              setErrors((e) => ({ ...e, ips: undefined }));
            }}
            options={MODES}
          />
          {ipMode !== 'off' ? (
            <TextField
              label={ipMode === 'allow' ? 'Allowed addresses' : 'Blocked addresses'}
              multiline
              minRows={4}
              value={ipText}
              onChange={(e) => {
                setIpText(e.target.value);
                setErrors((x) => ({ ...x, ips: undefined }));
              }}
              error={!!errors.ips}
              helperText={errors.ips ?? 'One per line, for example 203.0.113.7 or 10.0.0.0/8.'}
              placeholder={'203.0.113.7\n198.51.100.0/24'}
              slotProps={{ htmlInput: { spellCheck: false, className: 'font-mono' } }}
            />
          ) : null}
        </div>
      </Card>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={!dirty || save.isPending} onClick={reset}>
          Discard changes
        </Button>
        <Button type="submit" loading={save.isPending} disabled={!dirty}>
          Save rules
        </Button>
      </div>
    </form>
  );
}

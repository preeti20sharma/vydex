/** The policy form: its fields, client-side checks, the request body and server error mapping. */
import type { WatermarkLayer } from '@vaultstream/player-sdk';

import { ApiError } from '../../lib/api';
import type { Policy, PolicyInput } from '../../lib/developers';
import type { IpGeo } from '../../lib/playback';

export const MIN_TTL = 30;
export const MAX_TTL = 7 * 24 * 3600;

export type WatermarkMode = 'none' | 'layers' | 'template';

export interface PolicyForm {
  name: string;
  description: string;
  ttl: string;
  domains: string;
  allow: string;
  block: string;
  ips: string;
  except: string;
  watermarkMode: WatermarkMode;
  layers: WatermarkLayer[];
  template: string;
  player: string;
}

type FieldKey =
  'name' | 'description' | 'ttl' | 'rules' | 'allow' | 'block' | 'watermark' | 'player';
export type PolicyErrors = Partial<Record<FieldKey | 'form', string>>;

const splitList = (text: string, upper = false) =>
  text
    .split(/[\s,]+/)
    .map((s) => (upper ? s.trim().toUpperCase() : s.trim()))
    .filter(Boolean);

export function toForm(policy: Policy | null): PolicyForm {
  const geo = policy?.ip_geo ?? {};
  return {
    name: policy?.name ?? '',
    description: policy?.description ?? '',
    ttl: policy?.ttl != null ? String(policy.ttl) : '',
    domains: (policy?.domains ?? []).join(', '),
    allow: (geo.allow ?? []).join(', '),
    block: (geo.block ?? []).join(', '),
    ips: (geo.ips ?? []).join(', '),
    except: (geo.except ?? []).join(', '),
    watermarkMode: policy?.watermark_template
      ? 'template'
      : policy?.watermark.length
        ? 'layers'
        : 'none',
    layers: policy?.watermark ?? [],
    template: policy?.watermark_template ? String(policy.watermark_template) : '',
    player: policy?.player ? String(policy.player) : '',
  };
}

/** The same checks the server makes, so most mistakes show before saving. */
export function validatePolicy(form: PolicyForm): PolicyErrors {
  const errors: PolicyErrors = {};
  if (!form.name.trim()) errors.name = 'Give the policy a name.';
  else if (form.name.trim().length > 80) errors.name = 'Up to 80 characters.';
  if (form.description.length > 300) errors.description = 'Up to 300 characters.';
  if (form.ttl.trim()) {
    const ttl = Number(form.ttl);
    if (!Number.isInteger(ttl) || ttl < MIN_TTL || ttl > MAX_TTL)
      errors.ttl = `Whole seconds from ${MIN_TTL} to ${MAX_TTL}, or empty for the default.`;
  }
  const badCountry = (list: string) => splitList(list, true).find((c) => !/^[A-Z]{2}$/.test(c));
  const badAllow = badCountry(form.allow);
  if (badAllow) errors.allow = `“${badAllow}” is not a two-letter country code.`;
  const badBlock = badCountry(form.block);
  if (badBlock) errors.block = `“${badBlock}” is not a two-letter country code.`;
  if (form.watermarkMode === 'layers' && !form.layers.length)
    errors.watermark = 'Add a layer, or choose no watermark.';
  if (form.watermarkMode === 'template' && !form.template)
    errors.watermark = 'Pick a watermark template.';
  return errors;
}

export function toInput(form: PolicyForm): PolicyInput {
  const ipGeo: IpGeo = {};
  if (form.allow.trim()) ipGeo.allow = splitList(form.allow, true);
  if (form.block.trim()) ipGeo.block = splitList(form.block, true);
  if (form.ips.trim()) ipGeo.ips = splitList(form.ips);
  if (form.except.trim()) ipGeo.except = splitList(form.except);
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    ttl: form.ttl.trim() ? Number(form.ttl) : null,
    domains: splitList(form.domains),
    ip_geo: ipGeo,
    watermark: form.watermarkMode === 'layers' ? form.layers : [],
    watermark_template: form.watermarkMode === 'template' ? Number(form.template) : null,
    player: form.player ? Number(form.player) : null,
    offline: { allowed: false },
  };
}

/** Server error codes to the field they belong to. */
const CODE_FIELD: Record<string, FieldKey | 'form'> = {
  invalid_name: 'name',
  duplicate_name: 'name',
  invalid_ttl: 'ttl',
  invalid_rules: 'rules',
  invalid_watermark: 'watermark',
  watermark_template_not_found: 'watermark',
  player_not_found: 'player',
  policy_limit: 'form',
  offline_unavailable: 'form',
};

export function serverErrors(error: unknown): PolicyErrors {
  if (!(error instanceof ApiError)) return { form: (error as Error)?.message ?? 'Not saved.' };
  const field = CODE_FIELD[error.code];
  if (field) return { [field]: error.message };
  const details = error.fieldErrors();
  const mapped: PolicyErrors = {};
  for (const [key, message] of Object.entries(details)) {
    if (key === 'name' || key === 'description' || key === 'ttl' || key === 'player')
      mapped[key] = message;
    else if (key === 'domains' || key === 'ip_geo') mapped.rules = message;
    else if (key === 'watermark' || key === 'watermark_template') mapped.watermark = message;
    else mapped.form = message;
  }
  return Object.keys(mapped).length ? mapped : { form: error.message };
}

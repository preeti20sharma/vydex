/** The stream settings form shared by the create dialog and the Settings tab. */
import type {
  ChatMode,
  LatencyMode,
  LiveAccess,
  LiveStream,
  StreamChanges,
  StreamInput,
} from '../../lib/live';

export interface StreamForm {
  title: string;
  description: string;
  chatMode: ChatMode;
  slowMode: number;
  dvr: boolean;
  dvrWindow: number;
  record: boolean;
  latency: LatencyMode;
  schedule: boolean;
  /** `datetime-local` value, in the browser's time zone. */
  scheduledAt: string;
  /** Comma-separated sites allowed to embed. */
  domains: string;
  player: number | null;
  watermarkTemplate: number | null;
}

export type StreamFormErrors = Partial<Record<keyof StreamForm, string>>;

export const SLOW_MODES = [0, 5, 10, 30, 60, 120, 300];

export function slowModeLabel(seconds: number): string {
  if (!seconds) return 'Off';
  return seconds < 60 ? `${seconds} seconds` : `${seconds / 60} minute${seconds === 60 ? '' : 's'}`;
}

export const TITLE_MIN = 4;
export const TITLE_MAX = 200;

/** `2026-12-04T15:30` in local time, for a datetime-local input. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function defaultForm(access: LiveAccess | undefined, now = new Date()): StreamForm {
  const features = access?.features;
  const inAnHour = new Date(now.getTime() + 60 * 60 * 1000);
  inAnHour.setMinutes(0, 0, 0);
  return {
    title: '',
    description: '',
    chatMode: features?.chat === false ? 'off' : 'anonymous',
    slowMode: 0,
    dvr: features?.dvr !== false,
    dvrWindow: 1800,
    record: features?.recording !== false,
    latency: 'normal',
    schedule: false,
    scheduledAt: toLocalInput(inAnHour.toISOString()),
    domains: '',
    player: null,
    watermarkTemplate: null,
  };
}

function domainList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === 'string')
    return value
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
  return [];
}

export function formFromStream(stream: LiveStream): StreamForm {
  return {
    title: stream.title,
    description: stream.description,
    chatMode: stream.chat_mode,
    slowMode: stream.slow_mode_seconds,
    dvr: stream.dvr_enabled,
    dvrWindow: stream.dvr_window || 1800,
    record: stream.record,
    latency: stream.latency_mode,
    schedule: stream.status === 'scheduled' && !!stream.scheduled_at,
    scheduledAt: toLocalInput(stream.scheduled_at),
    domains: domainList(stream.domains).join(', '),
    player: stream.player,
    watermarkTemplate: stream.watermark_template,
  };
}

export function validateStream(form: StreamForm, now = new Date()): StreamFormErrors {
  const errors: StreamFormErrors = {};
  const title = form.title.trim();
  if (title.length < TITLE_MIN) errors.title = `Use at least ${TITLE_MIN} characters.`;
  else if (title.length > TITLE_MAX) errors.title = `Use at most ${TITLE_MAX} characters.`;
  if (form.schedule) {
    const at = new Date(form.scheduledAt);
    if (!form.scheduledAt || Number.isNaN(at.getTime()))
      errors.scheduledAt = 'Pick a date and time.';
    else if (at.getTime() <= now.getTime()) errors.scheduledAt = 'Pick a time in the future.';
  }
  return errors;
}

/** The create body: only what the form shows. */
export function createBody(form: StreamForm): StreamInput {
  return {
    title: form.title.trim(),
    chat_mode: form.chatMode,
    dvr_enabled: form.dvr,
    dvr_window: form.dvrWindow,
    record: form.record,
    latency_mode: form.latency,
    ...(form.schedule ? { scheduled_at: new Date(form.scheduledAt).toISOString() } : {}),
  };
}

/** The PATCH body: only fields that changed, so a live stream's locked fields aren't sent. */
export function changesBody(form: StreamForm, stream: LiveStream): StreamChanges {
  const before = formFromStream(stream);
  const body: StreamChanges = {};
  if (form.title.trim() !== before.title) body.title = form.title.trim();
  if (form.description !== before.description) body.description = form.description;
  if (form.chatMode !== before.chatMode) body.chat_mode = form.chatMode;
  if (form.slowMode !== before.slowMode) body.slow_mode_seconds = form.slowMode;
  if (form.dvr !== before.dvr) body.dvr_enabled = form.dvr;
  if (form.dvr && form.dvrWindow !== before.dvrWindow) body.dvr_window = form.dvrWindow;
  if (form.record !== before.record) body.record = form.record;
  if (form.latency !== before.latency) body.latency_mode = form.latency;
  if (
    form.schedule !== before.schedule ||
    (form.schedule && form.scheduledAt !== before.scheduledAt)
  )
    body.scheduled_at = form.schedule ? new Date(form.scheduledAt).toISOString() : null;
  if (form.domains.trim() !== before.domains) body.domains = domainList(form.domains);
  if (form.player !== before.player) body.player = form.player;
  if (form.watermarkTemplate !== before.watermarkTemplate)
    body.watermark_template_id = form.watermarkTemplate;
  return body;
}

/** API field names -> form fields, for 400 details. */
export const FIELD_OF: Record<string, keyof StreamForm> = {
  title: 'title',
  description: 'description',
  chat_mode: 'chatMode',
  slow_mode_seconds: 'slowMode',
  dvr_enabled: 'dvr',
  dvr_window: 'dvrWindow',
  record: 'record',
  latency_mode: 'latency',
  scheduled_at: 'scheduledAt',
  domains: 'domains',
  player: 'player',
  watermark_template_id: 'watermarkTemplate',
};

export function mapFieldErrors(fields: Record<string, string>): StreamFormErrors {
  const errors: StreamFormErrors = {};
  for (const [key, message] of Object.entries(fields)) {
    const field = FIELD_OF[key];
    if (field) errors[field] = message;
  }
  return errors;
}

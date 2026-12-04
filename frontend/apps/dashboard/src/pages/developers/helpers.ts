/** Formatting and form checks the Developers tabs share. */
import type { WebhookEventName } from '../../lib/developers';

/** "3 Dec 2026, 14:05" in the viewer's locale. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat().format(n);
}

export interface HookForm {
  url: string;
  description: string;
  events: WebhookEventName[];
}

/** Client-side checks; the server checks again (and resolves the host). */
export function validateHookForm(form: HookForm): Partial<Record<keyof HookForm, string>> {
  const errors: Partial<Record<keyof HookForm, string>> = {};
  const url = form.url.trim();
  if (!url) errors.url = 'Enter the URL that should receive events.';
  else {
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      errors.url = 'Use a full URL, such as https://example.com/webhooks.';
    }
    if (
      parsed &&
      parsed.protocol !== 'https:' &&
      !(parsed.protocol === 'http:' && parsed.hostname === 'localhost')
    )
      errors.url = 'Webhook URLs must use https.';
  }
  if (!form.events.length) errors.events = 'Pick at least one event.';
  return errors;
}

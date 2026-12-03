import { CSRF_COOKIE, readCookie } from '@vaultstream/api-client';

let csrfRequest: Promise<void> | null = null;

/** Make sure the CSRF cookie exists before the first write (Django sets it on GET /csrf/). */
export function ensureCsrf(): Promise<void> {
  if (readCookie(CSRF_COOKIE)) return Promise.resolve();
  csrfRequest ??= fetch('/api/app/csrf/', { credentials: 'include' })
    .then(() => undefined)
    .finally(() => {
      csrfRequest = null;
    });
  return csrfRequest;
}

export function csrfToken(): string {
  return readCookie(CSRF_COOKIE) ?? '';
}

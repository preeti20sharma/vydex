/**
 * Client for allauth's headless API (browser flavour, session cookie + CSRF).
 * Endpoints: https://docs.allauth.org/en/latest/headless/openapi-specification/
 *
 * Every call resolves (never throws on HTTP errors) to the same envelope allauth uses:
 * `status`, then `data`/`meta` on success or `errors` on failure. A 401 is not an error here: it
 * means "not signed in yet" and lists the `flows` still pending (verify email, two-factor).
 */
import { csrfToken, ensureCsrf } from './http';

export const AUTH_BASE = '/api/auth/browser/v1';

export interface AuthError {
  message: string;
  code: string;
  param?: string;
}

export interface AuthFlow {
  id: 'login' | 'signup' | 'verify_email' | 'mfa_authenticate' | 'provider_redirect' | string;
  is_pending?: boolean;
  provider?: { id: string; name: string };
  types?: string[];
}

export interface AuthUser {
  id: number | string;
  email: string;
  display: string;
  has_usable_password: boolean;
}

export interface AuthResponse<D = Record<string, unknown>> {
  status: number;
  data?: D & { user?: AuthUser; flows?: AuthFlow[] };
  meta?: { is_authenticated?: boolean; [key: string]: unknown };
  errors?: AuthError[];
}

export interface AuthConfig {
  account: { login_methods?: string[]; is_open_for_signup: boolean };
  socialaccount?: { providers: { id: string; name: string; flows: string[] }[] };
  mfa?: { supported_types: string[] };
}

export interface Authenticator {
  type: 'totp' | 'recovery_codes' | 'webauthn';
  created_at: number;
  last_used_at: number | null;
  total_code_count?: number;
  unused_code_count?: number;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export async function authRequest<D = Record<string, unknown>>(
  method: Method,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<AuthResponse<D>> {
  if (method !== 'GET') await ensureCsrf();
  let response: Response;
  try {
    response = await fetch(`${AUTH_BASE}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(method === 'GET' ? {} : { 'X-CSRFToken': csrfToken() }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return {
      status: 0,
      errors: [
        { code: 'network', message: 'We could not reach the server. Check your connection.' },
      ],
    };
  }
  const json = (await response.json().catch(() => ({}))) as AuthResponse<D> & {
    code?: string;
    message?: string;
  };
  // django-axes answers a lockout in our own API shape ({code, message}); fold it in.
  if (!json.errors && json.code && json.message && response.status >= 400) {
    json.errors = [{ code: json.code, message: json.message }];
  }
  if (response.status === 429 && !json.errors) {
    json.errors = [
      { code: 'rate_limited', message: 'Too many attempts. Wait a minute and try again.' },
    ];
  }
  return { ...json, status: json.status ?? response.status };
}

export const authApi = {
  config: () => authRequest<AuthConfig>('GET', '/config'),
  session: () => authRequest('GET', '/auth/session'),
  login: (email: string, password: string) =>
    authRequest('POST', '/auth/login', { email, password }),
  signup: (input: { name: string; email: string; password: string; terms: boolean }) =>
    authRequest('POST', '/auth/signup', input),
  logout: () => authRequest('DELETE', '/auth/session'),
  verifyEmail: (code: string) => authRequest('POST', '/auth/email/verify', { key: code }),
  resendVerification: () => authRequest('POST', '/auth/email/verify/resend'),
  requestPasswordReset: (email: string) => authRequest('POST', '/auth/password/request', { email }),
  checkResetKey: (key: string) =>
    authRequest('GET', '/auth/password/reset', undefined, { 'X-Password-Reset-Key': key }),
  resetPassword: (key: string, password: string) =>
    authRequest('POST', '/auth/password/reset', { key, password }),
  mfaAuthenticate: (code: string) => authRequest('POST', '/auth/2fa/authenticate', { code }),
  reauthenticate: (password: string) => authRequest('POST', '/auth/reauthenticate', { password }),
  changePassword: (current_password: string, new_password: string) =>
    authRequest('POST', '/account/password/change', { current_password, new_password }),
  authenticators: () => authRequest<Authenticator[]>('GET', '/account/authenticators'),
  totp: () =>
    authRequest<{ type: 'totp' }>('GET', '/account/authenticators/totp') as Promise<
      AuthResponse<{ type: 'totp' }> & { meta?: { secret?: string; totp_url?: string } }
    >,
  activateTotp: (code: string) => authRequest('POST', '/account/authenticators/totp', { code }),
  deactivateTotp: () => authRequest('DELETE', '/account/authenticators/totp'),
  recoveryCodes: () =>
    authRequest<{ unused_codes: string[]; unused_code_count: number; total_code_count: number }>(
      'GET',
      '/account/authenticators/recovery-codes',
    ),
  regenerateRecoveryCodes: () => authRequest('POST', '/account/authenticators/recovery-codes'),
};

/** Where the user goes next after a login, signup, verification or two-factor step. */
export type AuthStep = 'done' | 'verify_email' | 'mfa' | 'reauthenticate' | 'error';

export function nextAuthStep(response: AuthResponse): AuthStep {
  if (response.status === 200 && response.meta?.is_authenticated !== false) return 'done';
  if (response.status === 401) {
    const pending = response.data?.flows?.find((f) => f.is_pending);
    if (pending?.id === 'verify_email') return 'verify_email';
    if (pending?.id === 'mfa_authenticate') return 'mfa';
    if (pending?.id === 'reauthenticate' || pending?.id === 'mfa_reauthenticate')
      return 'reauthenticate';
  }
  return 'error';
}

/** Field errors keyed by input name, plus messages that belong to no field. */
export function splitErrors(errors: AuthError[] = []): {
  fields: Record<string, string>;
  general: string[];
} {
  const fields: Record<string, string> = {};
  const general: string[] = [];
  for (const e of errors) {
    if (e.param && !fields[e.param]) fields[e.param] = e.message;
    else if (!e.param) general.push(e.message);
  }
  return { fields, general };
}

/**
 * Start Google or Microsoft sign-in. allauth needs a real form POST (a top-level navigation) so
 * the browser can follow the redirects to the provider and back to `callbackUrl`.
 */
export async function redirectToProvider(provider: string, callbackPath: string) {
  await ensureCsrf();
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = `${AUTH_BASE}/auth/provider/redirect`;
  const fields = {
    provider,
    callback_url: `${window.location.origin}${callbackPath}`,
    process: 'login',
    csrfmiddlewaretoken: csrfToken(),
  };
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

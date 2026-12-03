/** Posting the public site forms to the API and reading its `{code, message, details}` errors. */

export type FieldErrors = Record<string, string>;

export type SubmitResult = { ok: true } | { ok: false; message: string; fieldErrors: FieldErrors };

/** Flattens DRF-style `details` ({field: ["msg"]}) into one message per field. */
export function toFieldErrors(details: unknown): FieldErrors {
  if (!details || typeof details !== 'object') return {};
  const out: FieldErrors = {};
  for (const [field, value] of Object.entries(details as Record<string, unknown>)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string') out[field] = first;
  }
  return out;
}

export async function submitForm(
  url: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<SubmitResult> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      message: 'We could not reach our servers. Check your connection and try again.',
      fieldErrors: {},
    };
  }
  if (res.ok) return { ok: true };
  let data: { message?: string; details?: unknown } = {};
  try {
    data = await res.json();
  } catch {
    // Non-JSON error page: fall through to the generic message.
  }
  if (res.status === 429) {
    return {
      ok: false,
      message: 'Too many attempts. Please wait a minute and try again.',
      fieldErrors: {},
    };
  }
  return {
    ok: false,
    message: data.message ?? 'Something went wrong on our side. Please try again.',
    fieldErrors: toFieldErrors(data.details),
  };
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

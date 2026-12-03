import { describe, expect, it, vi } from 'vitest';

import { isEmail, submitForm, toFieldErrors } from './forms';

const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );

describe('site forms', () => {
  it('flattens API field errors', () => {
    expect(toFieldErrors({ email: ['Enter a valid email address.'], name: 'Required' })).toEqual({
      email: 'Enter a valid email address.',
      name: 'Required',
    });
    expect(toFieldErrors(null)).toEqual({});
  });

  it('posts JSON and reports success', async () => {
    const fetchImpl = vi.fn(() => json(201, { id: 1 }));
    await expect(
      submitForm('https://api.test/api/site/contact/', { a: 1 }, fetchImpl),
    ).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.test/api/site/contact/',
      expect.objectContaining({ method: 'POST', body: '{"a":1}' }),
    );
  });

  it('returns the server message and field errors on 400', async () => {
    const fetchImpl = () =>
      json(400, {
        code: 'invalid',
        message: 'Check the highlighted fields.',
        details: { email: ['Bad'] },
      });
    await expect(submitForm('/x', {}, fetchImpl)).resolves.toEqual({
      ok: false,
      message: 'Check the highlighted fields.',
      fieldErrors: { email: 'Bad' },
    });
  });

  it('explains rate limits and network failures', async () => {
    const limited = await submitForm('/x', {}, () => json(429, {}));
    expect(limited.ok || limited.message).toMatch(/too many/i);
    const offline = await submitForm('/x', {}, () => Promise.reject(new TypeError('fetch failed')));
    expect(offline.ok || offline.message).toMatch(/could not reach/i);
  });

  it('validates email addresses', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('a b@c.d')).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';

import { createApiClient, readCookie } from './index';

describe('api client', () => {
  it('reads cookies', () => {
    expect(readCookie('vs_csrftoken', 'a=1; vs_csrftoken=abc%3D; b=2')).toBe('abc=');
    expect(readCookie('missing', 'a=1')).toBeUndefined();
  });

  it('sends CSRF on writes and the active organization on every call', async () => {
    Object.defineProperty(globalThis, 'document', {
      value: { cookie: 'vs_csrftoken=tok' },
      configurable: true,
    });
    const seen: Request[] = [];
    const fetchImpl = vi.fn(async (req: Request) => {
      seen.push(req);
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const api = createApiClient({
      baseUrl: 'http://x',
      getOrganizationId: () => 'org-1',
      fetch: fetchImpl as unknown as typeof fetch,
    });

    await api.GET('/api/app/me/');
    await api.PUT('/api/app/me/active-organization/', {
      body: { organization_id: '00000000-0000-0000-0000-000000000000' },
    });

    expect(seen[0]!.headers.get('X-CSRFToken')).toBeNull();
    expect(seen[0]!.headers.get('X-Organization')).toBe('org-1');
    expect(seen[1]!.headers.get('X-CSRFToken')).toBe('tok');
  });
});

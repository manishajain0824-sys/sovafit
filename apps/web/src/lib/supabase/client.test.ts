import { describe, expect, it, vi } from 'vitest';

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_unit_test');

import { createBrowserSupabase } from './client';

// Client components build this client during render (useMemo, an image URL), and Next renders them on the server
// first, where there is no `document`. The client's auth start-up reads the session cookies straight away; on the
// server that must find none instead of throwing an unhandled rejection into the Next log.
describe('createBrowserSupabase during server rendering', () => {
  it('has no document here, and starting the client reads no cookies and rejects nothing', async () => {
    expect(typeof document).toBe('undefined');
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      const supabase = createBrowserSupabase();
      const { data, error } = await supabase.auth.getSession();
      expect(error).toBeNull();
      expect(data.session).toBeNull();
      await new Promise((r) => setTimeout(r, 20));
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });
});

describe('createBrowserSupabase in the page', () => {
  it('too many requests while renewing the session: the session cookies stay', async () => {
    const user = { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    const session = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, expires_at: 1000, user });
    const start = `sb-127-auth-token=${encodeURIComponent(session)}`;
    const written: string[] = [];
    vi.stubGlobal('window', { location: { host: 'coach.test' } });
    vi.stubGlobal('document', {
      get cookie() {
        return start;
      },
      set cookie(c: string) {
        written.push(c);
      },
    });
    const asked = vi.fn(() => Promise.resolve(new Response('{"error_code":"over_request_rate_limit"}', { status: 429 })));
    vi.stubGlobal('fetch', asked);
    vi.useFakeTimers();
    try {
      const read = createBrowserSupabase().auth.getSession();
      await vi.advanceTimersByTimeAsync(60_000);
      await read;
      expect(asked).toHaveBeenCalled();
      expect(written).toEqual([]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

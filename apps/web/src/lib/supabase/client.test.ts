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

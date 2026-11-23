import type { SupabaseClient } from '@supabase/supabase-js';

// Tests only. The database gives a coach's token access to their workspace only for a session the coach website vouched
// for after two-step sign-in (migration 20261121010000_coach_db_enforcement.sql). A test that signs a coach in with a
// password stands in for the website: it vouches for that session with the service role. Harmless for clients.
export async function vouchForSession(admin: SupabaseClient, accessToken: string): Promise<void> {
  const part = accessToken.split('.')[1] ?? '';
  const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))) as {
    sub: string;
    session_id: string;
  };
  const now = Date.now();
  const { error } = await admin.from('coach_secure_sessions').upsert({
    session_id: claims.session_id,
    user_id: claims.sub,
    via: 'totp',
    auth_at: new Date(now - 60_000).toISOString(),
    expires_at: new Date(now + 24 * 3600_000).toISOString(),
  }, { onConflict: 'session_id' });
  if (error) throw error;
}

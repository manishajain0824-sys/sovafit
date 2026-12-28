import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authUnreachable, type DistanceUnit, type UnitPrefs, type Units } from '@caltracker/shared';
import { coachUnits } from '@/lib/coach-units';
import { createServerSupabase } from '@/lib/supabase/server';
import type { Verdict } from '@/lib/coach-security/rule';
import { ensureVouched, loadSecurityRow, loadVouch, readSecurityCookies, securityState, sessionClaims } from '@/lib/coach-security/server';

export type CoachContext = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  workspaceId: string;
  workspaceName: string;
  units: Units;
  /** The coach's own km/mi choice (profiles.distance_unit), or null when never chosen. */
  distanceUnit: DistanceUnit | null;
  /** Both display units: weight, and distance (the choice, else derived from kg/lb: resolveDistanceUnit). */
  unitPrefs: UnitPrefs;
  bio: string;
  /** Storage path in the avatars bucket (`{userId}/avatar.webp`), or null when there is no photo. */
  avatarPath: string | null;
  /** profiles.updated_at, used to bust the browser cache of a replaced photo. */
  profileUpdatedAt: string | null;
  /** How this session counts as secure (always 'secure' here: anything else redirected). */
  security: Extract<Verdict, { kind: 'secure' }>;
};

/**
 * Signed-out visitors go to /sign-in. Signed-in users without an owner/staff membership go to
 * /not-a-coach, which shows "This dashboard is for coaches. Clients use the CalTracker app."
 * V1 has one coach membership per user; if there are several, the earliest created wins.
 * Coach sign-in security (lib/coach-security/rule.ts): a session that isn't secure (passkey, authenticator code,
 * recovery code being turned into a new method, or a trusted device) goes to the set-up or the code step. Every coach
 * page, the coach layout and every coach server action call this, so the rule holds for actions too, not only pages.
 * A secure session is also vouched for in the database (coach_secure_sessions), which otherwise refuses a coach's token.
 * Wrapped in cache() so one request (layout, page and tab title) checks and queries once.
 */
export const requireCoach = cache(async (): Promise<CoachContext> => {
  const supabase = await createServerSupabase();
  // The token's signature is verified locally (getClaims, with the project's public signing key), not with a round
  // trip to Supabase Auth: the proxy has already refreshed the session, and every query below is still checked by
  // the database's row-level security with this same token.
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  // Out of reach is not signed out: the page stays shut and offers to try again (the proxy normally got there first).
  if (authUnreachable(authError)) throw new Error('Could not check the session: Supabase Auth did not answer');
  const user = auth?.claims;
  const claims = user ? sessionClaims(user) : null;
  if (!user?.sub || !claims) redirect('/sign-in');

  const [{ data, error }, profile, securityRow, securityCookies, vouched] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('workspace_id, workspaces(name)')
      .eq('user_id', user.sub)
      .in('role', ['owner', 'staff'])
      .order('created_at', { ascending: true })
      .limit(1),
    supabase.from('profiles').select('first_name, last_name, units, distance_unit, bio, avatar_path, updated_at').eq('id', user.sub).maybeSingle(),
    loadSecurityRow(supabase, user.sub),
    cookies().then((jar) => readSecurityCookies((name) => jar.get(name)?.value)),
    loadVouch(supabase, claims.sessionId),
  ]);
  if (error) throw new Error(`Could not load membership: ${error.message}`);
  if (profile.error) throw new Error(`Could not load profile: ${profile.error.message}`);

  const row = data[0];
  if (!row) redirect('/not-a-coach');

  const security = await securityState(supabase, claims, securityRow, securityCookies);
  if (security.route || security.verdict.kind !== 'secure') redirect(security.route ?? '/security');
  // The database only lets this token reach the coach's data once the website has vouched for the session (database
  // two-step, 20261121010000_coach_db_enforcement.sql). Done before any page query runs; a no-op once it is there.
  await ensureVouched(security, claims, vouched);
  return {
    userId: user.sub,
    email: user.email ?? '',
    firstName: profile.data?.first_name ?? '',
    lastName: profile.data?.last_name ?? '',
    workspaceId: row.workspace_id,
    workspaceName: row.workspaces?.name ?? '',
    ...coachUnits(profile.data),
    bio: profile.data?.bio ?? '',
    avatarPath: profile.data?.avatar_path ?? null,
    profileUpdatedAt: profile.data?.updated_at ?? null,
    security: security.verdict,
  };
});

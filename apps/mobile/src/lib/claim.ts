import { joinMessage, type JoinFailure } from './join-invite';
import { HEALTH_APP } from './platform-copy';
import { supabase } from './supabase';

export type ClaimedWorkspace = { workspaceId: string; workspaceName: string };

/** What the "Join <business>?" the client tapped was about: the invite link they opened, or the coach pendingInvite() named. */
export type JoinTarget = { token: string } | { workspaceId: string };
export type JoinRefusal = JoinFailure['reason'];
export type JoinAnswer = { ok: true; workspace: ClaimedWorkspace } | { ok: false; reason: JoinRefusal };

const REFUSALS: readonly string[] = ['not_found', 'used', 'expired', 'coach_account', 'other_coach'] satisfies JoinRefusal[];

/**
 * Links the signed-in user to the coach they said yes to, and only that one: when that invite can't be used the answer
 * says why, and no other invite is taken instead. Only on a tap on "Join <business>". Throws when the call fails.
 */
export async function joinConfirmedCoach(target: JoinTarget): Promise<JoinAnswer> {
  const { data, error } = await supabase.rpc(
    'join_confirmed_coach',
    'token' in target ? { p_token: target.token } : { p_workspace_id: target.workspaceId },
  );
  if (error) throw error;
  const row = data[0];
  if (row?.outcome === 'ok') return { ok: true, workspace: { workspaceId: row.workspace_id, workspaceName: row.workspace_name } };
  return { ok: false, reason: row && REFUSALS.includes(row.outcome) ? (row.outcome as JoinRefusal) : 'server' };
}

/**
 * Why joining `asked` didn't work, for Home. The check after a refused join can bring up another coach's invite: then the
 * text names the coach it is about, so it is never read as being about the new question.
 */
export function refusedMessage(refused: { asked: ClaimedWorkspace; reason: JoinRefusal }, shown: ClaimedWorkspace | null): string {
  const message = joinMessage(refused.reason, refused.asked.workspaceName);
  return shown && shown.workspaceId !== refused.asked.workspaceId ? `${refused.asked.workspaceName}: ${message}` : message;
}

/**
 * The coach whose invite is waiting for this client, read only (my_pending_invite: the most recently sent
 * one). The app shows "Join <business>?" and joins only when the client taps Join. Null on any failure.
 */
export async function pendingInvite(): Promise<ClaimedWorkspace | null> {
  const { data, error } = await supabase.rpc('my_pending_invite');
  if (error || !data) return null;
  const row = data[0];
  return row ? { workspaceId: row.workspace_id, workspaceName: row.workspace_name } : null;
}

/** When a coach removed this client (and they haven't joined anyone since): that coach's business name, else null. */
export async function removedFrom(): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_removal');
  if (error) return null; // Only changes the wording of the "ask your coach" screen, so never block on it.
  return data[0]?.workspace_name ?? null;
}

/**
 * The coach this client is linked to right now, read only: unlike joinConfirmedCoach() it never joins anyone.
 * Used when the app returns to the foreground, so a removed client is never moved to another coach without
 * asking (joining happens only when they tap "Join" or open an invite link).
 */
export async function currentWorkspace(): Promise<ClaimedWorkspace | null> {
  // Without the user's own token supabase-js sends the request with the public key instead (anon), which the database
  // refuses (42501), and that refusal would forget the saved coach link and move a connected client out. That happens
  // when the token expired in the background and the refresh on return failed (no signal yet); supabase-js then
  // answers every request without a token for a minute (its refresh cooldown). So: no session here means "only for
  // now" (the refresh error itself, or a plain error with no code), never a refusal (bug 14 Dec 2026).
  const { data: auth, error: authError } = await supabase.auth.getSession();
  if (!auth.session) throw authError ?? Object.assign(new Error('No signed-in session for the coach-link check'), { name: 'NoSessionError' });
  const { data, error, status } = await supabase
    .from('workspace_members')
    .select('workspace_id, workspaces(name)')
    .eq('role', 'client')
    .limit(1);
  // The HTTP status rides along, so the caller can tell an outage (5xx: keep the client in) from a refusal.
  if (error) throw Object.assign(error, { status });
  const row = data[0];
  return row ? { workspaceId: row.workspace_id, workspaceName: row.workspaces?.name ?? '' } : null;
}

/**
 * "Join Luca Fitness?" screen copy: who will see what, so joining is an informed choice. The health app is the phone's
 * own ("Apple Health" on iPhone, "Health Connect" on Android).
 */
export function joinQuestion(workspaceName: string, healthApp: string = HEALTH_APP): { title: string; body: string; button: string } {
  return {
    title: `Join ${workspaceName}?`,
    body: `${workspaceName} invited this email to train with them on Sovafit. If you join, they will see your workouts, meals, body scans, ${healthApp} numbers and form answers.`,
    button: `Join ${workspaceName}`,
  };
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { errorSummary } from '@caltracker/shared';

export type UndoResult =
  /** Deleted (or at least off its email address): the same email can be used again. */
  | { kind: 'removed' }
  /** The step that seemed to fail did go through (its reply was lost): the account is in a workspace and stays. */
  | { kind: 'linked'; workspaceId: string; role: string }
  /** Couldn't check, or couldn't let go of the address: nothing was deleted. */
  | { kind: 'kept' };

/** Deletes an account made moments ago. A failure logs its id, so it can be found, and nothing else about the person. */
export async function deleteNewAccount(admin: SupabaseClient, userId: string, where: string): Promise<void> {
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) console.error(`${where}: remove unused account ${userId} failed`, errorSummary(error));
}

/**
 * Undoes an account this request just created, and keeps the client invites sent to its email. Deleting an account
 * erases every invite to its address, from any coach (20261110000100_deletion_ready.sql). That is right for someone who
 * leaves, but here it would kill links the person still needs. So the account gives the address up before it is deleted.
 * The website's twin: deleteAccount in apps/web/src/lib/marketing/signup-db.ts.
 */
export async function undoNewAccount(admin: SupabaseClient, userId: string, where: string): Promise<UndoResult> {
  const { data: member, error: checkError } = await admin
    .from('workspace_members')
    .select('workspace_id, role')
    .eq('user_id', userId)
    .maybeSingle();
  if (checkError) {
    console.error(`${where}: check unused account ${userId} failed`, errorSummary(checkError));
    return { kind: 'kept' };
  }
  if (member) return { kind: 'linked', workspaceId: member.workspace_id, role: member.role };

  const { error: emailError } = await admin.auth.admin.updateUserById(userId, {
    email: `undone-${userId}@join.invalid`,
    email_confirm: true,
  });
  if (emailError) {
    console.error(`${where}: release email of unused account ${userId} failed`, errorSummary(emailError));
    return { kind: 'kept' };
  }
  await deleteNewAccount(admin, userId, where);
  return { kind: 'removed' };
}

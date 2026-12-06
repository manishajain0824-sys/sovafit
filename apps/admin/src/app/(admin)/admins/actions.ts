'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { adminErrorMessage, GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import type { AdminRole } from '@/lib/roles';
import { ensureFreshCode } from '@/lib/admin-security/verify';
import { createServerSupabase } from '@/lib/supabase/server';

const ROLES: readonly AdminRole[] = ['owner', 'support', 'readonly'];

/**
 * Adds an admin, or changes their role, by the email of an existing confirmed account. Needs a code from the last 10
 * minutes (`code`, if the dialog asked for one; the database checks it again).
 */
export async function setAdmin(email: string, role: string, code?: string): Promise<ActionResult> {
  const admin = await requireAdmin('owner');
  if (typeof email !== 'string' || typeof role !== 'string') return { ok: false, error: GENERIC_ERROR };
  const trimmed = email.trim();
  if (!trimmed.includes('@')) return { ok: false, error: 'Enter the email of their Sovafit account.' };
  if (!(ROLES as readonly string[]).includes(role)) return { ok: false, error: 'Pick a role.' };
  const supabase = await createServerSupabase();
  const fresh = await ensureFreshCode(supabase, admin.userId, code);
  if (!fresh.ok) return fresh;
  const { error } = await supabase.rpc('admin_set_admin', { p_email: trimmed, p_role: role as AdminRole });
  revalidatePath('/admins');
  if (error) return { ok: false, error: adminErrorMessage(error) };
  return { ok: true, message: `${trimmed} is now ${role}` };
}

/** `form`: the confirm dialog's fields (the code, once it asked for one). */
export async function removeAdmin(userId: string, form?: FormData): Promise<ActionResult> {
  const admin = await requireAdmin('owner');
  if (typeof userId !== 'string' || !UUID.test(userId)) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const fresh = await ensureFreshCode(supabase, admin.userId, form instanceof FormData ? form.get('code') : undefined);
  if (!fresh.ok) return fresh;
  const { error } = await supabase.rpc('admin_remove_admin', { p_user_id: userId });
  revalidatePath('/admins');
  if (error) return { ok: false, error: adminErrorMessage(error) };
  return { ok: true, message: 'Admin removed' };
}

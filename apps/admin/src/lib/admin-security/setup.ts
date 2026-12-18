import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { MESSAGES } from './fresh';
import * as store from './store';
import { checkAdminCode, type CodeResult } from './verify';

// Two-step set-up for an account an owner is about to make an admin (the database refuses to add one without it).
// It gives no access: nothing here touches admin_users or admin_secure_sessions. The caller passes the id from the
// verified session.

export type SetupStart = { ok: true; factorId: string; qrCode: string; secret: string } | { ok: false; error: string };

const FAILED = 'Could not start two-step set-up. Reload the page to try again.';

async function totpFactors(supabase: SupabaseClient<Database>) {
  const listed = await supabase.auth.mfa.listFactors();
  if (listed.error) throw new Error(`admin-security: list factors: ${listed.error.message}`);
  return listed.data.all.filter((f) => f.factor_type === 'totp');
}

export async function startSetup(supabase: SupabaseClient<Database>, userId: string): Promise<SetupStart> {
  const factors = await totpFactors(supabase);
  if (factors.some((f) => f.status === 'verified')) return { ok: false, error: MESSAGES.alreadySetUp };
  if (!(await store.takeSetup(userId))) return { ok: false, error: MESSAGES.tooManySetups };
  // A set-up that was started but never finished leaves an unverified factor: clear it and start again.
  for (const f of factors) await supabase.auth.mfa.unenroll({ factorId: f.id });
  const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (enrolled.error) return { ok: false, error: FAILED };
  return { ok: true, factorId: enrolled.data.id, qrCode: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret };
}

export async function finishSetup(supabase: SupabaseClient<Database>, userId: string, code: unknown, factorId: unknown): Promise<CodeResult> {
  const factors = await totpFactors(supabase);
  if (factors.some((f) => f.status === 'verified')) return { ok: false, error: MESSAGES.alreadySetUp };
  const checked = await checkAdminCode(supabase, userId, code, factorId);
  if (checked.ok) await store.noteSetup(userId);
  return checked;
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/ui';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { codeForNewPassword, redirectIfStale, securityContext } from '../context';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = { title: 'Enter code' };

/**
 * SEC1, after the password: the 6-digit code (with "Trust this device for 30 days"), a passkey for a coach without the
 * authenticator app, or a recovery code (?mode=recovery).
 */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  const [{ next, mode }, ctx] = await Promise.all([searchParams, securityContext()]);
  redirectIfStale(ctx);
  const to = coachNextPath(next);
  const v = ctx.state.verdict;
  const forPassword = codeForNewPassword(ctx, to);
  if (v.kind === 'secure' && !forPassword) redirect(to);
  if (v.kind !== 'not_secure' && !forPassword) redirect(ctx.state.route ?? '/security');
  const methods = await ctx.methods();
  if (!methods.passkey && !methods.totp) redirect('/security/setup');

  const recovery = mode === 'recovery' && !forPassword;
  const kind = recovery ? 'recovery' : methods.totp ? 'code' : 'passkey';
  const title = kind === 'recovery' ? 'Recovery code' : kind === 'code' ? 'Enter code' : 'Use your passkey';
  const note = kind === 'recovery' ? 'Each code works once.' : kind === 'code' ? 'From your authenticator app.' : 'Face ID, Touch ID or your phone.';
  return (
    <AuthShell title={title} note={note}>
      <VerifyForm userId={ctx.claims.userId} kind={kind} next={to} hasTotp={methods.totp} hasPasskey={methods.passkey} />
    </AuthShell>
  );
}

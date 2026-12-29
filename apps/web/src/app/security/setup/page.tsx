import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { sessionStepFor } from '@/lib/coach-security/rule';
import { redirectIfStale, securityContext } from '../context';
import { SetupFlow } from './setup-flow';

export const metadata: Metadata = { title: 'Secure your account' };

/**
 * SEC2: the required set-up after the next sign-in, and again after a recovery code. Passkey (recommended) or
 * authenticator app, then 10 recovery codes. No skip: the coach site stays locked (requireCoach) until it's done.
 */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, ctx] = await Promise.all([searchParams, securityContext()]);
  redirectIfStale(ctx);
  const to = coachNextPath(next);
  const v = ctx.state.verdict;
  if (v.kind === 'secure') redirect(to);
  if (v.kind === 'save_codes') return <SetupFlow userId={ctx.claims.userId} initialStep="codes" email={ctx.email} next={to} recovery={false} />;
  if (v.kind === 'recovery_setup') return <SetupFlow userId={ctx.claims.userId} initialStep="pick" email={ctx.email} next={to} recovery />;
  // First set-up: only while nothing is set up yet. Otherwise this is the code step's job.
  const m = await ctx.methods();
  if (m.passkey || m.totp) redirect(ctx.state.route ?? '/security');
  // First a one-time code to the account's email, so a password alone can't set two-step up before the coach does.
  const emailDone = sessionStepFor(ctx.state.facts) === 'email';
  return <SetupFlow userId={ctx.claims.userId} initialStep={emailDone ? 'pick' : 'email'} email={ctx.email} next={to} recovery={false} />;
}

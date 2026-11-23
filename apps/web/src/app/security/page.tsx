import { redirect } from 'next/navigation';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { securityContext } from './context';

/** Picks the right two-step page for this session: set-up, code step, method check, or straight on. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, ctx] = await Promise.all([searchParams, securityContext()]);
  const to = coachNextPath(next);
  const route = ctx.state.route;
  if (!route) redirect(to);
  redirect(to === '/home' ? route : `${route}?next=${encodeURIComponent(to)}`);
}

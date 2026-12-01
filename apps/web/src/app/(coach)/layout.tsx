import { coachAvatarUrl } from '@/lib/avatar-url';
import { requireCoach } from '@/lib/auth';
import { getBilling, loadWorkspaceBilling, renderedAt } from '@/lib/billing';
import { isInternalEmail, parseInternalEmails } from '@caltracker/shared';
import { loadUnreadTotal } from './messages/data';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadShareUsage } from '@/lib/privacy-prefs';
import { CoachChrome } from './coach-chrome';

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const coach = await requireCoach();
  const fullName = `${coach.firstName} ${coach.lastName}`.trim() || coach.email;
  const supabase = createServerSupabase();
  const [avatarUrl, unread, billing, limits, shareUsage] = await Promise.all([
    coachAvatarUrl(),
    // A failed count must not take the whole dashboard down; the sidebar badge refetches by itself in the browser.
    supabase.then((s) => loadUnreadTotal(s, coach.workspaceId, coach.userId)).catch(() => 0),
    // Trial days left (billing step 2); nothing while billing is switched off.
    supabase.then((s) => loadWorkspaceBilling(s, coach.workspaceId)).catch(() => ({ state: { kind: 'none' as const }, status: null })),
    // Client limits (billing step 4): payment failed / clients paused / subscription ended. Null while not enforced.
    getBilling(coach.workspaceId),
    // "Share anonymous usage statistics" (Profile). Unreadable = no analytics on this page rather than a guess.
    supabase.then((s) => loadShareUsage(s, coach.userId)).catch(() => false),
  ]);
  // PostHog gets the internal id only. The internal-account list is a server-only secret, so no email reaches the page.
  const person = {
    id: coach.userId,
    workspaceId: coach.workspaceId,
    internal: isInternalEmail(coach.email, parseInternalEmails(process.env.ANALYTICS_INTERNAL_EMAILS)),
    shareUsage,
  };
  return (
    <CoachChrome
      userId={coach.userId}
      workspaceId={coach.workspaceId}
      workspaceName={coach.workspaceName}
      fullName={fullName}
      avatarUrl={avatarUrl}
      unread={unread}
      trial={billing.state}
      limits={limits}
      now={renderedAt()}
      person={person}
    >
      {children}
    </CoachChrome>
  );
}

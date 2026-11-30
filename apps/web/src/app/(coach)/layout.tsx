import { BillingBanner } from '@/components/billing/billing-banner';
import { CoachAvatar } from '@/components/coach-avatar';
import { DiscardToast } from '@/components/forms/discard-toast';
import { AddedToast } from './assessments/in-person/add-to-client';
import { Suspense } from 'react';
import { LegalLinks } from '@/components/legal-links';
import { NavProgress } from '@/components/nav-progress';
import { Logo } from '@/components/ui';
import { coachAvatarUrl } from '@/lib/avatar-url';
import { requireCoach } from '@/lib/auth';
import { loadBilling, loadWorkspaceBilling, renderedAt } from '@/lib/billing';
import { TrialBanner } from '@/components/trial-banner';
import { AnalyticsProvider } from '@/lib/analytics/provider';
import { DraftOwner } from '@/lib/use-page-draft';
import { isInternalEmail, parseInternalEmails } from '@caltracker/shared';
import { CoachSidebar } from './coach-sidebar';
import type { NavIconName } from './nav-icons';
import { LibraryNavItem } from './library-menu';
import { loadUnreadTotal } from './messages/data';
import { MessagesNavLink } from './messages-nav-link';
import { NavLink } from './nav-link';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadShareUsage } from '@/lib/privacy-prefs';
import styles from './coach.module.css';

// `tab`: on an iPhone the tab bar has it, so the More sheet leaves it out.
// `firstInMore`: also the first tile of the iPhone's More sheet (Assessments, AS1), so it is listed twice: first for the
// sheet, and in its sidebar place (below Community) for iPad and desktop. `rail`: a shorter label for the iPad rail.
type NavItem = { href: string; label: string; icon: NavIconName; tab?: boolean; firstInMore?: boolean; rail?: string };
const NAV_BEFORE_LIBRARY: NavItem[] = [
  { href: '/home', label: 'Home', icon: 'home', tab: true },
  { href: '/clients', label: 'Clients', icon: 'clients', tab: true },
];
const NAV_AFTER_LIBRARY: NavItem[] = [
  { href: '/meals', label: 'Meals', icon: 'meals' },
  { href: '/activity', label: 'Activity', icon: 'activity' },
  { href: '/community', label: 'Community', icon: 'community' },
  // Run an assessment (also for someone not in the app yet), with Corrective and Forms (AS1).
  { href: '/assessments', label: 'Assessments', icon: 'assessments', firstInMore: true, rail: 'Assess\u00ADments' },
];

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
    supabase.then((s) => loadBilling(s, coach.workspaceId)).catch(() => null),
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
    <AnalyticsProvider person={person}>
    {/* Unsaved page drafts (lib/page-draft.ts) belong to this coach only. */}
    <DraftOwner userId={coach.userId}>
    {/* No session recordings on the coach site: its pages show client data, and there is no consent banner yet.
        (The recording gate component is kept for later but must not be mounted; a unit test checks that.) */}
    <div className={styles.shell}>
      {/* useSearchParams needs a Suspense boundary; the bar renders nothing until a link is tapped. */}
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      {/* First thing a keyboard user reaches: jumps past the menu to the page itself. */}
      <a href="#main-content" className={styles.skipLink} data-ph-safe="">
        Skip to content
      </a>
      <CoachSidebar userId={coach.userId} workspaceId={coach.workspaceId} initialUnread={unread}>
        <div className={styles.brand}>
          <Logo className={styles.logoFull} />
          <Logo variant="mark" className={styles.logoMark} />
          <p className={styles.workspace}>{coach.workspaceName}</p>
        </div>
        <nav aria-label="Main" className={styles.nav}>
          {NAV_BEFORE_LIBRARY.map(({ tab, ...item }) => (
            <NavLink key={item.href} {...item} className={tab ? styles.inTabBar : undefined} />
          ))}
          {/* Workouts, Exercises and Programs sit behind one Library item (an iPhone has it as a tab). */}
          <LibraryNavItem className={styles.inTabBar} />
          {/* Same order as the phone tab bar: Messages straight after Library (UI rules §8). */}
          <MessagesNavLink className={styles.inTabBar} />
          {NAV_AFTER_LIBRARY.filter((i) => i.firstInMore).map((item) => (
            <NavLink key={`more-${item.href}`} href={item.href} label={item.label} icon={item.icon} className={styles.onlyInMore} />
          ))}
          {NAV_AFTER_LIBRARY.map(({ tab, firstInMore, ...item }) => (
            <NavLink key={item.href} {...item} className={tab ? styles.inTabBar : firstInMore ? styles.notInMore : undefined} />
          ))}
        </nav>
        <div className={styles.bottom}>
          {/* Sign out is on the Profile page (it asks first). */}
          <NavLink href="/help" label="Help" icon="help" />
          <NavLink href="/profile" label="Profile" leading={<CoachAvatar url={avatarUrl} name={fullName} seed={coach.userId} />} />
          <LegalLinks className={styles.legal} />
        </div>
      </CoachSidebar>
      <main id="main-content" tabIndex={-1} className={styles.content}>
        {/* One banner at a time (mockups §3): a limits banner (payment failed, clients paused, subscription ended) wins;
            otherwise the trial's days left (step 2). */}
        <BillingBanner billing={limits} now={renderedAt()} fallback={<TrialBanner state={billing.state} />} />
        {children}
      </main>
      {/* "Form discarded · Undo" outlives the form page it was started on. */}
      <DiscardToast />
      <AddedToast />
    </div>
    </DraftOwner>
    </AnalyticsProvider>
  );
}

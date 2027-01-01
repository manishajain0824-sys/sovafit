import { Suspense, type ReactNode } from 'react';
import type { BillingState, TrialState, UnitsLike } from '@caltracker/shared';
import { BillingBanner } from '@/components/billing/billing-banner';
import { OffSubscription } from '@/components/billing/off-subscription';
import { DiscardToast } from '@/components/forms/discard-toast';
import { LegalLinks } from '@/components/legal-links';
import { LightRefreshSync } from '@/components/light-refresh-sync';
import { NavProgress } from '@/components/nav-progress';
import { SovaLauncher } from '@/components/sova/sova-launcher';
import { TrialBanner } from '@/components/trial-banner';
import { Logo } from '@/components/ui';
import { AnalyticsProvider } from '@/lib/analytics/provider';
import type { AnalyticsPerson } from '@/lib/analytics/client';
import { DraftOwner } from '@/lib/use-page-draft';
import { AddedToast } from './assessments/in-person/add-to-client';
import { CoachSidebar } from './coach-sidebar';
import { LibraryNavItem } from './library-menu';
import { MessagesNavLink, UnreadTotalProvider } from './messages-nav-link';
import type { NavIconName } from './nav-icons';
import { NavLink } from './nav-link';
import { NotificationBell, NotificationProvider } from './notifications/bell';
import styles from './coach.module.css';

// The coach site's frame (menu, banners, toasts) around every coach page. No directive and no data reads: the server
// layout (./layout.tsx) renders it with what it read on the server, and the shell pages' browser layout
// (app/(coach-shell)/shell-layout.tsx) with what it read in the browser, so both look exactly the same.

// `tab`: on an iPhone the tab bar has it, so the More sheet leaves it out.
// `firstInMore`: also the first tile of the iPhone's More sheet (Assessments, AS1), so it is listed twice: first for the
// sheet, and in its sidebar place (below Community) for iPad and desktop. `rail`: a shorter label for the iPad rail.
type NavItem = { href: string; label: string; icon: NavIconName; tab?: boolean; firstInMore?: boolean; rail?: string };
const NAV_BEFORE_LIBRARY: NavItem[] = [
  { href: '/home', label: 'Home', icon: 'home', tab: true },
  { href: '/clients', label: 'Clients', icon: 'clients', tab: true },
];
const NAV_AFTER_LIBRARY: NavItem[] = [
  // Meals, Recipes and Meal plans are tabs of one Nutrition page (N2 PR6); /meals stays the Meals tab.
  { href: '/nutrition', label: 'Nutrition', icon: 'nutrition' },
  { href: '/activity', label: 'Activity', icon: 'activity' },
  { href: '/community', label: 'Community', icon: 'community' },
  // Run an assessment (also for someone not in the app yet), with Corrective and Forms (AS1).
  { href: '/assessments', label: 'Assessments', icon: 'assessments', firstInMore: true, rail: 'Assess\u00ADments' },
  // The full-screen packages and prices presentation for consultations (Coaching Plans).
  { href: '/plans', label: 'Coaching Plans', icon: 'plans', rail: 'Plans' },
];

export type CoachChromeProps = {
  userId: string;
  workspaceId: string;
  workspaceName: string;
  fullName: string;
  avatarUrl: string | null;
  /** Unread messages for the menu badge (the sidebar refetches it in the browser). */
  unread: number;
  /** Unread notifications for the bell (a client logged a metric; the bell keeps it right in the browser). */
  notificationCount: number;
  /** Trial days left (billing step 2); { kind: 'none' } while billing is off. */
  trial: TrialState;
  /** Client limits (billing step 4); null while not enforced or unreadable. */
  limits: BillingState | null;
  /** When the page was rendered (ms), for the limits banner's dates. */
  now: number;
  /** PostHog's view of the coach (null: not known yet, nothing starts). */
  person: AnalyticsPerson | null;
  /** The coach's units, for Sova's workout card. */
  units: UnitsLike;
  /** False when the page draws the skip link itself (a shell page keeps one across its loading state). */
  skipLink?: boolean;
  children: ReactNode;
};

export function CoachChrome({ userId, workspaceId, workspaceName, unread, notificationCount, trial, limits, now, person, units, skipLink = true, children }: CoachChromeProps) {
  return (
    <AnalyticsProvider person={person}>
    {/* The light-theme refresh's switch (internal accounts first): lib/light-refresh.ts. */}
    <LightRefreshSync internal={person ? person.internal : null} />
    {/* Unsaved page drafts (lib/page-draft.ts) belong to this coach only. */}
    <DraftOwner userId={userId}>
    {/* No session recordings on the coach site: its pages show client data, and there is no consent banner yet.
        (The recording gate component is kept for later but must not be mounted; a unit test checks that.) */}
    {/* The bell's count, for the menu's bell and the iPhone's bells in the page headers alike. */}
    <NotificationProvider userId={userId} workspaceId={workspaceId} initial={notificationCount}>
    {/* The unread message total for the menu, the tab bar and the page (Home's Messages icon). */}
    <UnreadTotalProvider userId={userId} workspaceId={workspaceId} initial={unread}>
    <div className={styles.shell}>
      {/* useSearchParams needs a Suspense boundary; the bar renders nothing until a link is tapped. */}
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      {skipLink ? <SkipLink /> : null}
      <CoachSidebar userId={userId}>
        <div className={styles.brand}>
          <Logo className={styles.logoFull} />
          <Logo variant="mark" className={styles.logoMark} />
          <p className={styles.workspace}>{workspaceName}</p>
          {/* Desktop: top right of the page. iPad and iPhone: in each page header; the iPad rail's only where a page has none
              (bell.tsx). */}
          <NotificationBell placement="sidebar" />
          <NotificationBell placement="rail" />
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
          <NavLink href="/profile" label="Profile" icon="profile" />
          <LegalLinks className={styles.legal} />
        </div>
      </CoachSidebar>
      <main id="main-content" tabIndex={-1} className={styles.content}>
        {/* One banner at a time (mockups §3): a limits banner (payment failed, clients paused, subscription ended) wins;
            otherwise the trial's days left (step 2). */}
        <OffSubscription>
          <BillingBanner billing={limits} now={now} fallback={<TrialBanner state={trial} planBlocked={limits?.payments?.mayStillCharge === true || (limits?.payments?.newPlanBlocked ?? null) !== null} />} />
        </OffSubscription>
        {children}
      </main>
      {/* "Form discarded · Undo" outlives the form page it was started on. */}
      <DiscardToast />
      <AddedToast />
      {/* Sova, the coach assistant: nothing unless switched on for this coach's workspace. */}
      <SovaLauncher workspaceId={workspaceId} units={units} />
    </div>
    </UnreadTotalProvider>
    </NotificationProvider>
    </DraftOwner>
    </AnalyticsProvider>
  );
}

/** First thing a keyboard user reaches: jumps past the menu to the page itself. */
export function SkipLink() {
  return (
    <a href="#main-content" className={styles.skipLink} data-ph-safe="">
      Skip to content
    </a>
  );
}

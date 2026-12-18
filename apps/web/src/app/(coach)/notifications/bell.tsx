'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button, ButtonLink, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useBackLayer } from '@/lib/open-layer';
import { cycleTabTarget } from '../focus-trap';
import { useBrowserSupabase } from '../messages/use-realtime';
import { useTimeZone } from '../messages/time';
import { markAllNotificationsRead, markNotificationRead } from './actions';
import { reviewGoalChange } from '../calculators/macro-actions';
import { groupNumber } from '@caltracker/shared';
import type { FieldError } from '@/components/ui';
import { loadNotifications, type CoachNotificationItem } from '@/lib/coach-notifications';
import { NotificationContext, useCoachNotifications, useNotificationState } from './use-coach-notifications';
import styles from './bell.module.css';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const PHONE_QUERY = '(max-width: 599.98px)';
const IPAD_QUERY = '(min-width: 600px) and (max-width: 1199.98px)';

/** One live count (one Realtime subscription) for every bell on the page: the menu's and the page headers'. */
export function NotificationProvider({ userId, workspaceId, initial, children }: { userId: string; workspaceId: string; initial: number; children: ReactNode }) {
  const { count, refetch } = useCoachNotifications(userId, workspaceId, initial);
  const value = useMemo(() => ({ userId, workspaceId, count, refetch }), [userId, workspaceId, count, refetch]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

type List = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: CoachNotificationItem[] };

/**
 * The coach's bell: a client logged or changed a metric value. Desktop: top right of the page (a panel under the bell, the
 * page stays as it is); iPad and iPhone: top right of each main page's header, as on the redesigned Home
 * (iPad: a panel under the bell; iPhone: a bottom sheet). Beside the owl in the 76 px iPad rail it crowded the logo off
 * the rail's edge (Luis, 2026-12-04), and the rail has no height to spare for a row of its own on every page (the main
 * pages fit a landscape iPad's Safari window), so the rail's bell is only a fallback, on its own row under the owl, for
 * the pages without a header bell. Each placement shows only at its own size. The count comes from NotificationProvider (one
 * Realtime subscription for every bell); the list loads when the panel opens.
 */
/**
 * The CSS class of each placement: 'header' is the redesigned Home's page header on iPad and desktop; 'phone' is every
 * other main page's header, on iPhone and iPad; 'rail' is the iPad rail's, under the owl, only on a page with no header
 * bell (bell.module.css).
 */
const PLACEMENT_CLASS = { sidebar: styles.sidebar, rail: styles.rail, phone: styles.phone, header: styles.pageHeaderBell } as const;

const PAGE_BELLS = '[data-notification-bell="phone"], [data-notification-bell="header"]';

/** The page's own header bells that are drawn (a header a narrow layout hides doesn't count). */
function drawnPageBells(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(PAGE_BELLS)].filter((el) => el.getClientRects().length > 0);
}

/**
 * Whether the page shows a header bell of its own right now: one that is drawn, not only in the page (a header a
 * narrow layout hides, like Meals' list header while a meal is open, doesn't count). While a page is first loading
 * (a skeleton marked aria-busy in the page) it counts as having one, so the rail's bell doesn't flash in and out as the
 * header arrives; after that aria-busy is ignored (a Save button or a menu busy for a moment must not move the rail).
 * On a new address a header bell the page already drew hides the rail's before paint (never two bells for a frame);
 * otherwise the rail's stays put. Rechecked on any change to
 * the page and on resize, at most once a frame, and only at iPad widths. `enabled` false: no observers at all.
 */
export function usePageBellShown(enabled: boolean): boolean {
  const [shown, setShown] = useState(true);
  const pathname = usePathname();
  // Only the iPad rail draws it: on a desktop or a phone there is nothing to watch.
  const [ipad, setIpad] = useState(false);
  const firstLoad = useRef(true);
  const recheck = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    const query = window.matchMedia(IPAD_QUERY);
    const update = () => setIpad(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [enabled]);
  // A new address: if the new page brought a header bell, the rail's goes before paint (never two bells for a frame);
  // if it didn't, the rail's stays put (no jump between two pages without one). Then look again once the page is in.
  useLayoutEffect(() => {
    if (!enabled) return;
    firstLoad.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- before paint, only when a page bell is already drawn
    if (drawnPageBells().length > 0) setShown(true);
    recheck.current();
  }, [enabled, pathname]);
  useEffect(() => {
    if (!enabled || !ipad) return;
    let frame = 0;
    let settle = 0;
    const loading = () => {
      if (!firstLoad.current) return false;
      const busy = [...document.querySelectorAll('#main-content [aria-busy="true"]')].some((el) => el.getClientRects().length > 0);
      if (!busy) firstLoad.current = false;
      return busy;
    };
    const pageHasBell = () => drawnPageBells().length > 0 || loading();
    const check = () => {
      frame = 0;
      if (pageHasBell()) {
        window.clearTimeout(settle);
        settle = 0;
        setShown(true);
      } else if (!settle) {
        // Only once the page has had a moment to draw its header: a page still arriving shows no rail bell in between.
        settle = window.setTimeout(() => {
          settle = 0;
          if (!pageHasBell()) setShown(false);
        }, 400);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    recheck.current = schedule;
    check();
    // A header bell that just appeared hides the rail's at once (the observer runs before paint); anything else waits a frame.
    const observer = new MutationObserver(() => {
      if (drawnPageBells().length > 0) {
        window.clearTimeout(settle);
        settle = 0;
        setShown(true);
      } else schedule();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-busy', 'data-open', 'data-screen'] });
    window.addEventListener('resize', schedule);
    return () => {
      recheck.current = () => {};
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
  }, [enabled, ipad]);
  return shown;
}

export function NotificationBell({ placement }: { placement: 'sidebar' | 'rail' | 'phone' | 'header' }) {
  const state = useNotificationState();
  // The iPad rail's bell is a fallback: only on a page that shows no header bell of its own.
  const pageBellShown = usePageBellShown(placement === 'rail');
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (!refocus) return;
    buttonRef.current?.focus();
    // The rail's bell leaves once its panel closes if the page drew a header bell meanwhile: focus goes there instead.
    if (placement === 'rail') {
      requestAnimationFrame(() => {
        if (!buttonRef.current?.isConnected) drawnPageBells()[0]?.focus();
      });
    }
  }, [placement]);
  // Back (and iOS swipe-back) closes the panel, not the page.
  useBackLayer(open, () => close(true));
  if (!state) return null;
  if (placement === 'rail' && pageBellShown && !open) return null;
  const { count } = state;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cx(styles.bell, PLACEMENT_CLASS[placement])}
        aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-ph-capture-attribute-label={`notifications_${placement}`}
        data-notification-bell={placement}
        onClick={() => setOpen((o) => !o)}
      >
        <BellIcon />
        {count > 0 ? (
          <span className={styles.badge} aria-hidden="true" data-bell-badge="">
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </button>
      {open ? (
        <Panel
          sheet={placement === 'phone' && window.matchMedia(PHONE_QUERY).matches}
          under={placement !== 'rail'}
          trigger={buttonRef}
          close={close}
        />
      ) : null}
    </>
  );
}

function Panel({
  sheet,
  under = false,
  trigger,
  close,
}: {
  sheet: boolean;
  /** Under the bell, right edges lined up (a bell in a page header) instead of beside the menu. */
  under?: boolean;
  trigger: React.RefObject<HTMLButtonElement | null>;
  close: (refocus: boolean) => void;
}) {
  const state = useNotificationState()!;
  const { userId, workspaceId, count, refetch } = state;
  const supabase = useBrowserSupabase();
  const timeZone = useTimeZone();
  const [list, setList] = useState<List>({ kind: 'loading' });
  const [marking, setMarking] = useState(false);
  const [markFailed, setMarkFailed] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const panelRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const openedOn = useRef(pathname);

  // Each load has a number; only the newest one's answer is shown (an older, slower one never overwrites it).
  const latest = useRef(0);
  const load = useCallback(() => {
    const n = ++latest.current;
    loadNotifications(supabase, userId, workspaceId, 30, { timeZone }).then(
      (items) => {
        if (n === latest.current) setList({ kind: 'ready', items });
      },
      () => {
        if (n === latest.current) setList((l) => (l.kind === 'ready' ? l : { kind: 'error' }));
      },
    );
  }, [supabase, userId, workspaceId, timeZone]);
  // On open, and again whenever the count moves while it is open (a new value came in, another tab read some).
  useEffect(load, [load, count]);

  // A new page (a line tapped, Back) closes it.
  useEffect(() => {
    if (pathname !== openedOn.current) close(false);
  }, [pathname, close]);

  // Beside the desktop sidebar, level with the top of the window, or under a page header's bell; the iPhone sheet is
  // placed by CSS.
  useLayoutEffect(() => {
    if (sheet) return;
    const position = () => {
      if (under) {
        const bell = trigger.current?.getBoundingClientRect();
        const width = Math.min(380, window.innerWidth - 100);
        const top = (bell?.bottom ?? 0) + 8;
        // Never past the window's foot (a short window: split view, the keyboard up): the list scrolls instead.
        setPlace({ top, left: Math.max(8, (bell?.right ?? width) - width), maxHeight: `min(560px, calc(100dvh - ${Math.round(top)}px - 8px))` });
        return;
      }
      const edge = trigger.current?.closest('aside')?.getBoundingClientRect().right ?? 0;
      setPlace({ top: 16, left: edge + 8 });
    };
    position();
    window.addEventListener('resize', position);
    // Under a bell in a page header, the panel follows the bell as the page scrolls.
    if (under) window.addEventListener('scroll', position, { passive: true });
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position);
    };
  }, [sheet, under, trigger]);

  // Focus moves in; Escape closes (focus back on the bell); Tab goes round the panel (and the bell beside the popover;
  // the iPhone sheet is modal, its bell is behind the scrim, so Tab stays in the sheet); a press outside
  // closes it; a change of size (rotation, split view) closes it too, as the bell it belongs to may be hidden now.
  useEffect(() => {
    const panel = panelRef.current;
    panel?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      } else if (e.key === 'Tab') {
        const items = Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.getClientRects().length > 0);
        const list = [...items, ...(!sheet && trigger.current ? [trigger.current] : [])];
        const target = cycleTabTarget(list.length, list.indexOf(document.activeElement as HTMLElement), e.shiftKey);
        if (target !== null) {
          e.preventDefault();
          list[target]?.focus();
        }
      }
    };
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!panel?.contains(at) && !trigger.current?.contains(at)) close(false);
    };
    const phone = window.matchMedia(PHONE_QUERY);
    const onSize = () => close(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    phone.addEventListener('change', onSize);
    const root = document.documentElement;
    const overflow = root.style.overflow;
    if (sheet) root.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
      phone.removeEventListener('change', onSize);
      if (sheet) root.style.overflow = overflow;
    };
  }, [close, trigger, sheet]);

  const markAll = async () => {
    setMarking(true);
    setMarkFailed(false);
    try {
      await markAllNotificationsRead();
      setList((l) => (l.kind === 'ready' ? { kind: 'ready', items: l.items.map((i) => ({ ...i, unread: false })) } : l));
    } catch {
      setMarkFailed(true);
    } finally {
      setMarking(false);
      refetch();
    }
  };

  const anyUnread = count > 0 || (list.kind === 'ready' && list.items.some((i) => i.unread));
  // Rendered on <body>: the rail is a scrolling sticky <aside>, and iOS Safari clips fixed elements inside such a
  // scroller (see LibraryNavItem).
  return createPortal(
    <>
      {sheet ? <div className={styles.backdrop} aria-hidden="true" /> : null}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={sheet ? true : undefined}
        aria-labelledby="notifications-title"
        tabIndex={-1}
        className={cx(styles.panel, sheet && styles.sheet)}
        style={place}
        data-notifications-panel=""
      >
        {sheet ? <span className={styles.grab} aria-hidden="true" /> : null}
        <div className={styles.header}>
          <h2 id="notifications-title" className={styles.title} data-ph-safe="">
            Notifications
          </h2>
          {anyUnread ? (
            <Button variant="quiet" size="compact" pending={marking} onClick={() => void markAll()} phSafe>
              Mark all read
            </Button>
          ) : null}
          {sheet ? (
            <button type="button" className={styles.close} aria-label="Close notifications" onClick={() => close(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          ) : null}
        </div>
        {markFailed ? <ErrorText code="notifications_mark_failed" className={styles.problem} /> : null}
        <div className={styles.body}>
          {list.kind === 'loading' ? (
            <ul className={styles.list} aria-label="Loading notifications" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <li key={i} className={styles.skeletonRow}>
                  <span className={styles.skeletonAvatar} />
                  <span className={styles.skeletonLines}>
                    <span />
                    <span />
                  </span>
                </li>
              ))}
            </ul>
          ) : list.kind === 'error' ? (
            <div className={styles.problem}>
              <ErrorText code="notifications_load_failed" />
              <Button variant="secondary" size="compact" onClick={load} phSafe>
                Retry
              </Button>
            </div>
          ) : list.items.length === 0 ? (
            <p className={styles.empty} data-ph-safe="">
              Nothing new. You&apos;ll see it here when a client logs a value.
            </p>
          ) : (
            <ul className={styles.list} aria-label="Notifications">
              {list.items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={n.href}
                    className={cx(styles.row, n.unread && styles.unread)}
                    data-notification-id={n.id}
                    onClick={() => {
                      // The Metrics tab marks this client's lines read too; this one goes straight away.
                      if (n.unread) void markNotificationRead(n.id).then(refetch, refetch);
                      close(false);
                    }}
                  >
                    <span className={styles.avatar} aria-hidden="true">
                      {n.initials}
                    </span>
                    <span className={styles.text}>
                      <span className={styles.line}>{n.line}</span>
                      <span className={styles.meta}>
                        {n.when}
                        {n.unread ? (
                          <>
                            {' · '}
                            <b className={styles.new}>New</b>
                          </>
                        ) : null}
                      </span>
                    </span>
                    {n.unread ? <span className={styles.dot} aria-hidden="true" /> : null}
                  </Link>
                  {n.extraDay ? (
                    <ExtraDayActions
                      item={n}
                      extra={n.extraDay}
                      onNavigate={() => {
                        if (n.unread) void markNotificationRead(n.id).then(refetch, refetch);
                        close(false);
                      }}
                      onDismiss={() => void markNotificationRead(n.id).then(refetch, refetch)}
                    />
                  ) : null}
                  {n.goal ? <GoalChangeCard goal={n.goal} onDone={() => { refetch(); load(); }} /> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

/**
 * Under a "<First> changed their nutrition goal" line: old → new, the client's note, and Keep (accept it) / Restore
 * (put the coach's numbers back; the client gets a push). Answered elsewhere: no buttons.
 */
function GoalChangeCard({ goal, onDone }: { goal: NonNullable<CoachNotificationItem['goal']>; onDone: () => void }) {
  const [pending, setPending] = useState<'keep' | 'restore' | null>(null);
  const [done, setDone] = useState<'keep' | 'restore' | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const answer = async (action: 'keep' | 'restore') => {
    setPending(action);
    setError(null);
    try {
      const r = await reviewGoalChange(goal.changeId, action);
      if (r.ok) setDone(action);
      else setError({ code: r.code });
      onDone();
    } catch {
      setError({ code: 'goal_review_failed' });
    } finally {
      setPending(null);
    }
  };
  return (
    <div className={styles.goal}>
      {goal.summary.map((l) => (
        <span key={l}>{l}</span>
      ))}
      {goal.note ? <span className={styles.goalNote}>“{goal.note}”</span> : null}
      {done ? (
        <span className={styles.meta} role="status">
          {done === 'keep' ? 'Kept.' : 'Restored. The client gets a push.'}
        </span>
      ) : goal.pending ? (
        <span className={styles.goalActions}>
          <Button variant="primary" size="compact" pending={pending === 'keep'} disabled={pending !== null} onClick={() => void answer('keep')} phSafe>
            Keep
          </Button>
          {goal.restoreKcal !== null ? (
            <Button variant="secondary" size="compact" pending={pending === 'restore'} disabled={pending !== null} onClick={() => void answer('restore')} phSafe>
              Restore {groupNumber(goal.restoreKcal)}
            </Button>
          ) : null}
        </span>
      ) : null}
      {error ? <ErrorText code={error.code} /> : null}
    </div>
  );
}

/** Under an "extra workout day" line (energy loop): Open energy week, Edit week plan, Reschedule workout, Dismiss. No new write path. */
export function ExtraDayActions({
  item,
  extra,
  onNavigate,
  onDismiss,
}: {
  item: CoachNotificationItem;
  extra: NonNullable<CoachNotificationItem['extraDay']>;
  onNavigate: () => void;
  onDismiss: () => void;
}) {
  return (
    <span className={styles.extraActions} data-extra-day-actions="">
      <ButtonLink href={item.href} variant="primary" size="compact" onClick={onNavigate} phSafe>
        Open energy week
      </ButtonLink>
      <ButtonLink href={extra.editHref} variant="secondary" size="compact" onClick={onNavigate} phSafe>
        Edit week plan
      </ButtonLink>
      <ButtonLink href={extra.rescheduleHref} variant="secondary" size="compact" onClick={onNavigate} phSafe>
        Reschedule workout
      </ButtonLink>
      {item.unread ? (
        <Button variant="quiet" size="compact" onClick={onDismiss} phSafe>
          Dismiss
        </Button>
      ) : null}
    </span>
  );
}

function BellIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}

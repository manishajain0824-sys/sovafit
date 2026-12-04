'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useBackLayer } from '@/lib/open-layer';
import { cycleTabTarget } from '../focus-trap';
import { useBrowserSupabase } from '../messages/use-realtime';
import { useTimeZone } from '../messages/time';
import { markAllNotificationsRead, markNotificationRead } from './actions';
import { loadNotifications, type CoachNotificationItem } from '@/lib/coach-notifications';
import { NotificationContext, useCoachNotifications, useNotificationState } from './use-coach-notifications';
import styles from './bell.module.css';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const PHONE_QUERY = '(max-width: 599.98px)';

/** One live count (one Realtime subscription) for every bell on the page: the menu's and the page headers'. */
export function NotificationProvider({ userId, workspaceId, initial, children }: { userId: string; workspaceId: string; initial: number; children: ReactNode }) {
  const { count, refetch } = useCoachNotifications(userId, workspaceId, initial);
  const value = useMemo(() => ({ userId, workspaceId, count, refetch }), [userId, workspaceId, count, refetch]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

type List = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: CoachNotificationItem[] };

/**
 * The coach's bell: a client logged or changed a metric value. Desktop: beside the logo in the sidebar (a panel beside
 * the menu, the page stays as it is); iPad and iPhone: top right of each main page's header, as on the redesigned Home
 * (iPad: a panel under the bell; iPhone: a bottom sheet). The iPad rail has no bell: beside the owl in a 76 px rail it
 * crowded the logo off the rail's edge (Luis, 2026-12-04), and the rail has no height to spare for a row of its own on a
 * landscape iPad. Each placement shows only at its own size. The count comes from NotificationProvider (one
 * Realtime subscription for every bell); the list loads when the panel opens.
 */
/**
 * The CSS class of each placement: 'header' is the redesigned Home's page header on iPad and desktop; 'phone' is every
 * other main page's header, on iPhone and iPad.
 */
const PLACEMENT_CLASS = { sidebar: styles.sidebar, phone: styles.phone, header: styles.pageHeaderBell } as const;

export function NotificationBell({ placement }: { placement: 'sidebar' | 'phone' | 'header' }) {
  const state = useNotificationState();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);
  // Back (and iOS swipe-back) closes the panel, not the page.
  useBackLayer(open, () => close(true));
  if (!state) return null;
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
          under={placement !== 'sidebar'}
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
        setPlace({ top: (bell?.bottom ?? 0) + 8, left: Math.max(8, (bell?.right ?? width) - width) });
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
                    href={`/clients/${n.clientId}/metrics`}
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

function BellIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}

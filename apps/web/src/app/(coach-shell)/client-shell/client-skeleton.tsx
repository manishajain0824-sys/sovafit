'use client';

import { useEffect, useRef } from 'react';
import { CLIENT_TABS } from '@/app/(coach)/clients/[clientId]/client-tabs';
import page from '@/app/(coach)/clients/[clientId]/client-page.module.css';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import type { ClientTabSegment } from '@/lib/client-shell-paths';
import { rememberUrl } from '@/lib/history-back';
import shell from '../shell.module.css';
import styles from './client-skeleton.module.css';

/**
 * A swipe on the placeholder's tab strip (a slow phone: drawn, and swiped, before the scripts run) is carried to the
 * next placeholder and then to the real tabs (ClientTabs `swiped`), instead of snapping back to the start.
 */
let carried = 0;
/** The swipe carried to the real tabs, once (a later visit's placeholder starts at the start again). */
export function swipedTabs(): number {
  const n = carried;
  carried = 0;
  return n;
}

// The client page while it loads: the real bar and tab strip with grey blocks for the photo and name, so nothing jumps
// when the client arrives, and the tab's own placeholder below. Announced once to screen readers.

/** The whole page (first load). `tab`: undefined while the coach gate checks (the address isn't read yet). */
export function ClientPageSkeleton({ tab }: { tab?: ClientTabSegment | null | undefined }) {
  const current = tab === 'body' ? 'metrics' : tab;
  const strip = useRef<HTMLDivElement>(null);
  // The address (the calendar's week, say) is remembered as soon as the page is drawn, as the server page's calendar
  // did on arrival: "Back to …" from a page opened straight after uses it (browsers without the Navigation API), even
  // before the coach check and the data are in.
  useEffect(() => {
    rememberUrl();
  }, []);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    // Swiped before the scripts ran: keep it; else take the swipe carried from the one before.
    if (el.scrollLeft > 0) carried = el.scrollLeft;
    else if (carried > 0) el.scrollLeft = carried;
    // (Read on every scroll: once React removes the strip, it can no longer say where it was.)
    const note = () => {
      carried = el.scrollLeft;
    };
    el.addEventListener('scroll', note, { passive: true });
    return () => el.removeEventListener('scroll', note);
  }, []);
  return (
    <div className={page.page} aria-busy="true">
      <span className={shell.srOnly} role="status">
        Loading
      </span>
      <div className={page.sticky} aria-hidden="true">
        <div className={page.utility}>
          <span className={page.utilityBack}>
            <ChevronIcon direction="left" size={22} />
            <span>Clients</span>
          </span>
        </div>
        <div className={cx('card-l1', page.who)}>
        <div className={page.bar}>
          <span className={page.barBack}>
            <ChevronIcon direction="left" size={22} />
          </span>
          <span className={cx(page.avatar, shell.block)} />
          <span className={cx(shell.block, styles.name)} />
        </div>
        <div className={page.tabsWrap}>
          <div ref={strip} className={page.tabs} data-tabs-strip="">
            <ul className={page.tabList}>
              {CLIENT_TABS.map((t) => (
                <li key={t.label}>
                  <span
                    data-short={'short' in t ? t.short : undefined}
                    className={cx(page.tab, current !== undefined && t.segment === current && page.tabCurrent)}
                  >
                    {'short' in t ? <span className={page.tabLong}>{t.label}</span> : t.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        </div>
      </div>
      <div className={page.panel}>
        <PanelBlocks />
      </div>
    </div>
  );
}

/** One tab loading (the bar and tabs are already there). */
export function PanelSkeleton() {
  return (
    <div aria-busy="true">
      <span className={shell.srOnly} role="status">
        Loading
      </span>
      <PanelBlocks />
    </div>
  );
}

function PanelBlocks() {
  return (
    <div className={styles.panel} aria-hidden="true">
      <span className={cx(shell.block, styles.card)} />
      <span className={cx(shell.block, styles.card, styles.short)} />
      <span className={cx(shell.block, styles.card)} />
    </div>
  );
}

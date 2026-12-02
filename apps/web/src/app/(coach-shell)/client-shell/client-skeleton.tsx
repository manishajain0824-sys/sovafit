'use client';

import { CLIENT_TABS } from '@/app/(coach)/clients/[clientId]/client-tabs';
import page from '@/app/(coach)/clients/[clientId]/client-page.module.css';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import type { ClientTabSegment } from '@/lib/client-shell-paths';
import shell from '../shell.module.css';
import styles from './client-skeleton.module.css';

// The client page while it loads: the real bar and tab strip with grey blocks for the photo and name, so nothing jumps
// when the client arrives, and the tab's own placeholder below. Announced once to screen readers.

/** The whole page (first load). `tab`: undefined while the coach gate checks (the address isn't read yet). */
export function ClientPageSkeleton({ tab }: { tab?: ClientTabSegment | null | undefined }) {
  const current = tab === 'body' ? 'metrics' : tab;
  return (
    <div className={page.page} aria-busy="true">
      <span className={shell.srOnly} role="status">
        Loading
      </span>
      <div className={page.sticky} aria-hidden="true">
        <div className={page.bar}>
          <span className={page.barBack}>
            <ChevronIcon direction="left" size={22} />
            <span className={page.barBackText}>Clients</span>
          </span>
          <span className={cx(page.avatar, shell.block)} />
          <span className={cx(shell.block, styles.name)} />
        </div>
        <div className={page.tabsWrap}>
          <div className={page.tabs}>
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

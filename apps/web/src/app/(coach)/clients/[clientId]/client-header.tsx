'use client';

import Link from 'next/link';
import { BackLink } from '@/components/back-link';
import { useState, type ReactNode } from 'react';
import { assistantSwitchWords } from '@caltracker/shared';
import { OffIcon } from '@/components/sova/icons';
import { MoreMenu } from '@/components/more-menu';
import { StableImg } from '@/components/stable-img';
import { Chip } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import { initials } from '../avatar';
import { RemoveClientDialog } from '../row-actions';
import styles from './client-page.module.css';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

export const CLIENT_NAME_ID = 'client-name';

/**
 * Another of this client's page addresses, opened in place: the client page is one prebuilt shell
 * (app/(coach-shell)/client-shell) that follows the address, so no request to the server is needed.
 */
function openInPlace(href: string) {
  window.history.pushState(null, '', href);
  window.scrollTo(0, 0);
}

function MessageIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
    </svg>
  );
}

/** "Turned off AI": the client switched Sova off for their data. Pointing at it, or reaching it by key or tap, explains it. */
function AiOffTag({ firstName }: { firstName: string }) {
  return (
    <span className={styles.aiOff}>
      <Chip tone="neutral" tabIndex={0} aria-describedby="ai-off-tip" className={cx(styles.pastChip, styles.aiChip)} data-testid="ai-off">
        <OffIcon />
        {assistantSwitchWords.chip}
      </Chip>
      <span id="ai-off-tip" role="tooltip" className={cx('card-l1', styles.aiTip)}>{assistantSwitchWords.chipTip(firstName)}</span>
    </span>
  );
}

/**
 * The client page's bar: back to Clients, the client's photo (or initials) and name, Message (or a past client's message
 * history) and "⋯" with Client settings and, for a current client, Remove client (red; it asks first, with the same
 * explanation as everywhere else). On a phone it is one small row that stays at the top with the tabs.
 */
export function ClientHeader({
  client,
  children,
}: {
  /** The tabs: they sit inside the card, under a divider. */
  children?: ReactNode;
  client: { id: string; name: string; firstName: string; removedAt: string | null; avatarUrl?: string | null; notificationsOff?: boolean; aiOff?: boolean };
}) {
  const past = client.removedAt !== null;
  const [removing, setRemoving] = useState(false);
  // A refresh or shared link with ?sheet=remove-<id> asks again (UI rules §8.3).
  useSheetOnLoad((id) => {
    if (past || id !== `remove-${client.id}`) return false;
    setRemoving(true);
    return true;
  });

  return (
    <>
      {/* Desktop and iPad: "‹ Clients" on a row of its own above the card (the shell's bell sits at its right end on a
          desktop). A phone has the arrow inside the card instead; CSS shows one of the two, so only one is ever read. */}
      <div className={styles.utility}>
        <BackLink href="/clients" className={styles.utilityBack} aria-label="Back to Clients">
          <ChevronIcon direction="left" size={22} />
          <span aria-hidden="true">Clients</span>
        </BackLink>
      </div>
      <div className={cx('card-l1', styles.who)}>
    <header className={styles.bar}>
      <BackLink href="/clients" className={styles.barBack} aria-label="Back to Clients">
        <ChevronIcon direction="left" size={22} />
      </BackLink>
      {client.avatarUrl ? (
        <StableImg src={client.avatarUrl} className={cx(styles.avatar, styles.avatarPhoto)} />
      ) : (
        <span aria-hidden="true" className={styles.avatar}>
          {initials(client.name)}
        </span>
      )}
      {/* The name and its tags share the room left by the buttons; below desktop a tag sits under the name, so it never
          squeezes the name to one letter per line on an iPhone. */}
      <div className={styles.nameBlock}>
        <h1 id={CLIENT_NAME_ID} tabIndex={-1} className={styles.name} title={client.name}>
          {client.name}
        </h1>
        {past ? <Chip tone="neutral" phSafe className={styles.pastChip}>Past client</Chip> : null}
        {!past && client.notificationsOff ? <Chip tone="neutral" phSafe className={styles.pastChip} data-testid="notifications-off">Notifications off</Chip> : null}
        {!past && client.aiOff ? <AiOffTag firstName={client.firstName || client.name} /> : null}
      </div>
      <div className={styles.barActions}>
        {/* iPhone and iPad: the bell, left of Message as on every page header (desktop has it in the menu). One separate
            element: removing this span (and .barBell in client-page.module.css) leaves the row whole, with no gap. */}
        <span className={styles.barBell}>
          <NotificationBell placement="phone" />
        </span>
        {past ? (
          <Link href={`/clients/${client.id}/training#message-history`} prefetch={false} className={styles.barIconButton} aria-label="Message history" title="Message history">
            <MessageIcon />
          </Link>
        ) : (
          <Link href={`/messages/${client.id}`} className={cx(styles.barIconButton, styles.barMessage)} aria-label="Message" title={`Message ${client.firstName || client.name}`}>
            <MessageIcon />
            <span className={styles.barMessageText} aria-hidden="true">Message</span>
          </Link>
        )}
        {/* ⋯ is a menu (UI rules §5.5); Remove client… is red and asks first in the one pop-up (§10). */}
        <MoreMenu
          label="More for this client"
          className={styles.menuWrap}
          items={[
            { label: 'Client settings', onSelect: () => openInPlace(`/clients/${client.id}/settings`) },
            // Questionnaires (QN5): opens the Forms tab with the Send form pop-up.
            ...(past ? [] : [{ label: 'Send form', onSelect: () => openInPlace(`/clients/${client.id}/forms?sheet=send-form`) }]),
            ...(past ? [] : [{ label: 'Remove client…', onSelect: () => setRemoving(true), danger: true }]),
          ]}
        />
      </div>
    </header>
        {children}
      </div>
      {removing ? <RemoveClientDialog userId={client.id} name={client.name} focusAfterId={CLIENT_NAME_ID} onClose={() => setRemoving(false)} /> : null}
    </>
  );
}

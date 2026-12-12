'use client';

import { cancelInvite } from '@/app/(coach)/clients/actions';
import { ConfirmButton } from '@/app/(coach)/clients/confirm-button';
import styles from './billing.module.css';

export type PendingInvite = { id: string; email: string; sentOn: string };

/**
 * Pending invites hold a seat (spec §6): each with a one-tap Cancel invite (asks first, like the Clients list), so the
 * coach can free a seat right where they hit the limit.
 */
export function PendingInvites({ invites, idPrefix }: { invites: readonly PendingInvite[]; idPrefix: string }) {
  if (invites.length === 0) return null;
  return (
    <ul className={styles.inviteList} id={`${idPrefix}-invites`} tabIndex={-1} aria-label="Pending invites">
      {invites.map((i) => (
        <li key={i.id} className={styles.inviteRow}>
          <span className={styles.inviteText}>
            <span className={styles.inviteEmail}>{i.email}</span>
            <span className={styles.inviteDate}>{`Invited ${i.sentOn}`}</span>
          </span>
          <ConfirmButton
            label="Cancel invite"
            ariaLabel={`Cancel invite ${i.email}`}
            title="Cancel this invite?"
            body="The link in their email stops working, and the seat is free again."
            confirmLabel="Cancel invite"
            onConfirm={() => cancelInvite(i.id)}
            focusAfterId={`${idPrefix}-invites`}
            historyId={`${idPrefix}-cancel-${i.id}`}
          />
        </li>
      ))}
    </ul>
  );
}

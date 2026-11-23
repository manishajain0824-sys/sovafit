'use client';

import { localDateOf } from '@caltracker/shared';
import styles from './forms.module.css';

export type PickClient = { id: string; firstName: string; lastName: string; joinedAt?: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Joined the app today" or "Client since Sep" (with the year when it isn't this one). */
export function clientSince(joinedAt: string | undefined, now = new Date()): string | null {
  if (!joinedAt) return null;
  const day = localDateOf(joinedAt);
  const today = localDateOf(now);
  if (day === today) return 'Joined the app today';
  const [y, m] = day.split('-');
  return `Client since ${MONTHS[Number(m) - 1]}${y === today.slice(0, 4) ? '' : ` ${y}`}`;
}

export const initialsOf = (first: string, last = '') => `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase() || '?';

/** One client as a radio card: initials, name, since when (boards QN9, QN10). */
export function ClientPick({ client, name, checked, onPick }: { client: PickClient; name: string; checked: boolean; onPick: () => void }) {
  const since = clientSince(client.joinedAt);
  return (
    <label className={styles.pick}>
      <span className={styles.pickAvatar} aria-hidden="true">
        {initialsOf(client.firstName, client.lastName)}
      </span>
      <span className={styles.pickText}>
        <span className={styles.pickName}>{`${client.firstName} ${client.lastName}`.trim()}</span>
        {since ? (
          <span className={styles.caption} suppressHydrationWarning>
            {since}
          </span>
        ) : null}
      </span>
      <input type="radio" name={name} checked={checked} onChange={onPick} style={{ marginLeft: 'auto' }} />
    </label>
  );
}

import Link from 'next/link';
import styles from './admin.module.css';

export type ActivityView = 'notifications' | 'invites' | 'audit';

/** Activity is one place: notifications and invites (/logs) and admin actions (/audit, support and owners). */
export function ActivityTabs({ view, canAudit, person }: { view: ActivityView; canAudit: boolean; person?: string | null }) {
  const q = person ? `&person=${person}` : '';
  const items = [
    { id: 'notifications', label: 'Notifications', href: `/logs?tab=notifications${q}` },
    { id: 'invites', label: 'Invites', href: `/logs?tab=invites${q}` },
    ...(canAudit ? [{ id: 'audit', label: 'Admin actions', href: '/audit' }] : []),
  ];
  return (
    <div className={styles.tabs} role="navigation" aria-label="Activity type">
      {items.map((i) => (
        <Link key={i.id} href={i.href} aria-current={i.id === view ? 'page' : undefined} className={`${styles.tab} ${i.id === view ? styles.tabActive : ''}`}>{i.label}</Link>
      ))}
    </div>
  );
}

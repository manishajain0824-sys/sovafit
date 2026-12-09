import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from '../assessments/assessments.module.css';

const TABS = [
  { href: '/clients', label: 'All clients' },
  { href: '/clients/inbody', label: 'InBody scans' },
] as const;

/** The tab row on Clients (board #1, Dec 8): All clients, and InBody scans (every client's latest scan). Same look as the Assessments tabs. */
export function ClientsTabs({ current }: { current: (typeof TABS)[number]['href'] }) {
  return (
    <nav aria-label="Clients sections">
      <ul className={styles.tabs}>
        {TABS.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              className={cx(styles.tab, t.href === current && styles.tabOn)}
              aria-current={t.href === current ? 'page' : undefined}
              data-ph-capture-attribute-label={`clients_tab_${t.href === '/clients' ? 'all' : 'inbody'}`}
              data-ph-safe=""
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

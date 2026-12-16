import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './assessments.module.css';

export type AssessmentsTab = 'clients' | 'in-person' | 'inbody' | 'corrective' | 'forms';

const TABS: readonly { id: AssessmentsTab; href: string; label: string }[] = [
  { id: 'clients', href: '/assessments', label: 'Clients' },
  { id: 'in-person', href: '/assessments/in-person', label: 'In person' },
  // The same screen as Clients › InBody scans (coach, Dec 8: reachable from both).
  { id: 'inbody', href: '/assessments/inbody', label: 'InBody scans' },
  { id: 'corrective', href: '/assessments/corrective', label: 'Corrective' },
  { id: 'forms', href: '/assessments/forms', label: 'Forms' },
];

/**
 * The tab row under "Run an assessment" (AS2): Clients (with how many need something), In person (people not linked
 * yet), Corrective and Forms (moved from Library, unchanged inside). Each tab is its own address.
 */
export function AssessmentsTabs({ current, counts }: { current: AssessmentsTab; counts: { clients: number; inPerson: number } }) {
  return (
    <nav aria-label="Assessments sections">
      <ul className={styles.tabs}>
        {TABS.map((t) => {
          const n = t.id === 'clients' ? counts.clients : t.id === 'in-person' ? counts.inPerson : 0;
          return (
            <li key={t.id}>
              <Link
                href={t.href}
                className={cx(styles.tab, t.id === current && styles.tabOn)}
                aria-current={t.id === current ? 'page' : undefined}
                data-ph-capture-attribute-label={`assessments_tab_${t.id}`}
                data-ph-safe=""
              >
                {t.label}
                {n > 0 ? (
                  <span className={styles.tabCount}>
                    {n}
                    <span className={styles.srOnly}>{t.id === 'clients' ? ' need something' : ' not linked'}</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

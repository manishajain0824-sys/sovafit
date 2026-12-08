import type { Metadata } from 'next';
import { ListRow, PageHeader, RowList } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { requireCoach } from '@/lib/auth';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { LibraryTabs } from '../library-tabs';
import { CALCULATOR_ICONS } from './icons';
import { CALCULATORS } from './registry';
import styles from './calculators.module.css';

export const metadata: Metadata = { title: 'Calculators' };

export default async function CalculatorsPage() {
  await requireCoach();
  return (
    <div className={styles.page}>
      <PageHeader
        title="Calculators"
        subtitle={<span className={styles.intro}>Quick estimates from tests you run with a client. Save a result to their Metrics, or send macros as their goal.</span>}
        action={<NotificationBell placement="phone" />}
      />
      <LibraryTabs current="/calculators" />
      <RowList aria-label="Calculators">
        {CALCULATORS.map((c) => (
          <ListRow
            key={c.slug}
            href={`/calculators/${c.slug}`}
            title={<span data-ph-safe="">{c.name}</span>}
            meta={<span data-ph-safe="">{c.sub}</span>}
            leading={<span className={styles.rowIcon} aria-hidden="true">{CALCULATOR_ICONS[c.icon]}</span>}
            end={<ChevronIcon direction="right" />}
            linkProps={{ 'data-ph-capture-attribute-label': `calculator_open_${c.slug.replace('-', '_')}` }}
          />
        ))}
      </RowList>
    </div>
  );
}

import Link from 'next/link';
import { billingFlags, FLAG_FILTERS, flagLabel, type BillingFlag, type BillingRow } from '@/lib/billing';
import styles from './admin.module.css';
import { Pill, type PillTone } from './pill';

const TONE: Record<BillingFlag, PillTone> = { over_limit: 'tape', near_limit: 'blue', trial_ending: 'blue', paused: 'grey' };

/** The coach's billing flags as pills ("Near limit", "Trial ends in 2 days"); nothing when all is fine. */
export function BillingFlags({ row, now }: { row: BillingRow; now: Date }) {
  const flags = billingFlags(row, now);
  if (flags.length === 0) return null;
  return (
    <span className={styles.flagList}>
      {flags.map((f) => <Pill key={f} tone={TONE[f]}>{flagLabel(f, row, now)}</Pill>)}
    </span>
  );
}

/** "All · Over limit · Near limit · …" links that set ?flag= (other params kept). */
export function FlagFilter({ selected, hrefFor }: { selected: BillingFlag | null; hrefFor: (flag: BillingFlag | null) => string }) {
  const options: Array<{ key: BillingFlag | null; label: string }> = [{ key: null, label: 'All' }, ...FLAG_FILTERS];
  return (
    <nav className={styles.tabs} aria-label="Filter by flag">
      {options.map((o) => {
        const active = o.key === selected;
        return (
          <Link key={o.label} href={hrefFor(o.key)} aria-current={active ? 'page' : undefined} className={`${styles.tab} ${active ? styles.tabActive : ''}`} scroll={false}>
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

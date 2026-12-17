import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { barRects, chartSummary, type ChartPoint } from '@/lib/chart';
import styles from './ds.module.css';

/** Admin design system: the pieces the new Homes are made of. No data calls; everything comes in as props. */

export function ScreenHeader({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>{title}</h1>
      {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
    </header>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>;
}

/** A named region. `hero` is for one card per screen. */
export function Card({ title, hero = false, children }: { title: string; hero?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={hero ? styles.hero : styles.card}>
      <h2 id={id} className={styles.cardTitle}>{title}</h2>
      {children}
    </section>
  );
}

export function Tile({ label, value, note, children }: { label: string; value: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.tile}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{value}</span>
      {note ? <span className={styles.note}>{note}</span> : null}
      {children}
    </div>
  );
}

export type StatusTone = 'neutral' | 'good' | 'watch' | 'problem';

/** A status in words; the colour only repeats them. */
export function StatusPill({ tone = 'neutral', children }: { tone?: StatusTone; children: string }) {
  return <span className={`${styles.pill} ${styles[tone]}`}>{children}</span>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>;
}

/** Something planned but not built: said plainly, never an empty table. */
export function NotBuilt({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.empty}>
      <StatusPill>Not built yet</StatusPill>
      <p className={styles.cardTitle}>{title}</p>
      <p className={styles.note}>{children}</p>
    </div>
  );
}

export function LinkRow({ links }: { links: ReadonlyArray<{ href: string; label: string }> }) {
  return (
    <ul className={styles.links}>
      {links.map((l) => (
        <li key={l.href}><Link href={l.href} className={styles.linkButton}>{l.label}</Link></li>
      ))}
    </ul>
  );
}

export function BarChart({ title, points }: { title: string; points: readonly ChartPoint[] }) {
  const summary = chartSummary(title, points);
  return (
    <div>
      <svg className={styles.chart} viewBox="0 0 300 80" role="img" aria-label={summary}>
        {barRects(points, 300, 80).map((r, i) => <rect key={points[i]!.label} className={styles.bar} rx={4} {...r} />)}
      </svg>
      <p className={styles.note}>{summary}</p>
    </div>
  );
}

export function Skeleton() {
  return <div className={styles.skeleton} aria-hidden="true" />;
}

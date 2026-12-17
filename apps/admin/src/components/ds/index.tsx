import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { barShares, chartSummary, type ChartPoint } from '@/lib/chart';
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

export function Grid({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return <div className={compact ? styles.gridCompact : styles.grid}>{children}</div>;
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

/** Marks anything made up, so it can never be read as a real number. */
export function SampleBadge() {
  return <span className={`${styles.pill} ${styles.sample}`}>Sample data</span>;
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

/** A short list inside a card: what it is, and a small note under it. */
export function ItemList({ items }: { items: ReadonlyArray<{ title: string; note: string }> }) {
  return (
    <ul className={styles.items}>
      {items.map((i) => (
        <li key={i.title} className={styles.item}>
          <span className={styles.itemTitle}>{i.title}</span>
          <span className={styles.note}>{i.note}</span>
        </li>
      ))}
    </ul>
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
  const shares = barShares(points);
  return (
    <figure className={styles.chartBox} role="img" aria-label={chartSummary(title, points)}>
      <figcaption className={styles.note}>{title}</figcaption>
      <div className={styles.chart}>
        {points.map((p, i) => (
          <div key={p.label} className={styles.column}>
            <span className={styles.barValue}>{p.value}</span>
            <span className={styles.bar} style={{ blockSize: `${shares[i]! * 5}rem` }} />
            <span className={styles.note}>{p.label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function Skeleton() {
  return <div className={styles.skeleton} aria-hidden="true" />;
}

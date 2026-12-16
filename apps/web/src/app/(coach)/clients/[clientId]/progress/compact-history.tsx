import { formatScanNumber, formatShortDate, rosterChange } from '@caltracker/shared';
import type { IsoDate, Units } from '@caltracker/shared';
import { MoreMenu, type MoreMenuItem } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import type { ScanRow } from './load';
import styles from './compact-history.module.css';

/** Wide panel: one row per scan with these columns (board #1, Dec 8). Narrow: date, body fat, muscle, weight. */
const WIDE = [
  { key: 'weight_kg', label: 'Weight', change: false },
  { key: 'body_fat_pct', label: 'Body fat', change: true },
  { key: 'smm_kg', label: 'Muscle', change: true },
  { key: 'lbm_kg', label: 'Lean', change: false },
  { key: 'bmi', label: 'BMI', change: false },
  { key: 'bmr_kcal', label: 'BMR', change: false },
  { key: 'visceral_fat', label: 'Visc.', change: false },
] as const;
const NARROW = [
  { key: 'body_fat_pct', label: 'Body fat' },
  { key: 'smm_kg', label: 'Muscle' },
  { key: 'weight_kg', label: 'Weight' },
] as const;

/**
 * A client's scan history as compact rows (Clients › InBody scans panel), newest first, each change since the scan
 * before: body fat down and muscle up in green, the other way in red, weight in neither. The client Metrics tab keeps
 * its own cards and table (ProgressSection without `compact`).
 */
export function CompactHistory({ scans, units, today, menuFor }: { scans: ScanRow[]; units: Units; today: IsoDate; menuFor: ((s: ScanRow) => MoreMenuItem[]) | null }) {
  const value = (s: ScanRow, key: string) => (s.values[key] === undefined ? '–' : formatScanNumber(key, s.values[key], units));
  const change = (i: number, key: string) => {
    const now = scans[i]!.values[key];
    if (now === undefined) return null;
    const before = scans.slice(i + 1).find((p) => p.values[key] !== undefined)?.values[key];
    if (before === undefined) return null;
    const c = rosterChange(key, now, before, units);
    return <span className={cx(styles.delta, styles[c.tone])}>{c.text}</span>;
  };
  const menu = (s: ScanRow) => (menuFor ? <MoreMenu label={`More for the ${formatShortDate(s.measuredOn, today)} scan`} items={menuFor(s)} /> : null);
  const by = (s: ScanRow) => (s.source === 'client' ? <small className={styles.by}>by client</small> : null);

  return (
    <div className={styles.wrap}>
      <table className={styles.wide}>
        <caption className={styles.caption}>Scan history, newest first · mass in {units}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {WIDE.map((c) => (
              <th key={c.key} scope="col">{c.label}</th>
            ))}
            {menuFor ? <th scope="col"><span className={styles.srOnly}>Actions</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {scans.map((s, i) => (
            <tr key={s.id}>
              <td>
                <b>{formatShortDate(s.measuredOn, today)}</b>
                {by(s)}
              </td>
              {WIDE.map((c) => (
                <td key={c.key}>
                  {value(s, c.key)}
                  {c.change ? change(i, c.key) : null}
                </td>
              ))}
              {menuFor ? <td className={styles.menu}>{menu(s)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>

      <div className={styles.narrow}>
        <div className={cx(styles.row, styles.head)} aria-hidden="true">
          <span>Date</span>
          {NARROW.map((c) => (
            <span key={c.key}>{c.label}</span>
          ))}
          {menuFor ? <span /> : null}
        </div>
        <ul className={styles.list} aria-label={`Scan history, newest first, mass in ${units}`}>
          {scans.map((s, i) => (
            <li key={s.id} className={styles.row}>
              <span>
                <b>{formatShortDate(s.measuredOn, today)}</b>
                {by(s)}
              </span>
              {NARROW.map((c) => (
                <span key={c.key} className={styles.cell}>
                  <span className={styles.srOnly}>{c.label} </span>
                  {value(s, c.key)}
                  {change(i, c.key)}
                </span>
              ))}
              {menuFor ? <span className={styles.menu}>{menu(s)}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { IsoDate } from '@caltracker/shared';
import { adherencePercent, type Overview } from '@/lib/home-v2/data';
import { customRangeError, periodLabel, periodRange, type Period } from '@/lib/home-v2/layout';
import { ErrorText } from '@/components/ui';
import { Chevron } from './section-card';
import type { OverviewTileKey } from './overview-detail';
import styles from './v2.module.css';

const icon = (d: string) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const ICONS = {
  clients: icon('M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 19v-1a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8'),
  adherence: icon('M5 20v-5M10 20V10M15 20v-8M20 20V5'),
  forms: icon('M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4'),
  prs: icon('M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4'),
};

/** "Sent in these 7 days" / "Sent in these 30 days" / "Sent in this range". */
const inThese = (p: Period) => (p.kind === '7d' ? 'in these 7 days' : p.kind === '30d' ? 'in these 30 days' : 'in this range');

function PeriodPicker({ period, today, onChange }: { period: Period; today: IsoDate; onChange: (p: Period) => void }) {
  const [open, setOpen] = useState(false);
  const range = periodRange(period, today);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [custom, setCustom] = useState(period.kind === 'custom');
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const error = custom ? customRangeError(from, to) : null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (p: Period) => {
    onChange(p);
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div className={styles.periodWrap} ref={wrap} data-long={periodLabel(period).length > 16 ? '' : undefined}>
      <button
        ref={button}
        type="button"
        className={styles.periodButton}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Period: ${periodLabel(period)}`}
        onClick={() => {
          setCustom(period.kind === 'custom');
          setFrom(range.from);
          setTo(range.to);
          setOpen((o) => !o);
        }}
      >
        {periodLabel(period)}
        <Chevron />
      </button>
      {open ? (
        <div id={menuId} className={styles.periodMenu} role="dialog" aria-label="Period">
          {(['7d', '30d'] as const).map((kind) => (
            <button key={kind} type="button" aria-pressed={!custom && period.kind === kind} className={styles.periodOption} onClick={() => pick({ kind })}>
              {periodLabel({ kind })}
              {!custom && period.kind === kind ? <span aria-hidden="true">✓</span> : null}
            </button>
          ))}
          <button type="button" aria-pressed={custom} className={styles.periodOption} onClick={() => setCustom(true)}>
            Custom range
            {custom ? <span aria-hidden="true">✓</span> : null}
          </button>
          {custom ? (
            <form
              className={styles.customRange}
              onSubmit={(e) => {
                e.preventDefault();
                if (!error) pick({ kind: 'custom', from, to });
              }}
            >
              <label>
                From
                <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} required />
              </label>
              <label>
                To
                <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required />
              </label>
              <div className={styles.customFoot}>
                {error ? <ErrorText code={error} className={styles.customError} /> : null}
                <button type="submit" className={styles.doneButton} disabled={error !== null}>
                  Apply
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export { PeriodPicker };

/** The four Client overview numbers (one database call: coach_home_overview). */
export function OverviewTiles({
  overview,
  period,
  failed,
  onRetry,
  onOpen,
}: {
  overview: Overview | null;
  period: Period;
  failed: boolean;
  onRetry: () => void;
  /** Tap a tile: what its number is made of (overview-detail.tsx). */
  onOpen: (tile: OverviewTileKey) => void;
}) {
  if (failed) {
    return (
      <div className={styles.problem}>
        <ErrorText code="home_overview_failed" />
        <button type="button" className={styles.editButton} onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }
  const o = overview;
  const pct = o ? adherencePercent(o) : null;
  const tiles = [
    { key: 'clients', label: 'Active clients', value: o ? String(o.activeClients) : '–', sub: o && o.pausedClients > 0 ? `${o.pausedClients} paused, not counted` : 'Current clients' },
    { key: 'adherence', label: 'Workout adherence', short: 'Adherence', value: pct === null ? '–' : `${pct}%`, sub: o ? `${o.doneWorkouts} of ${o.dueWorkouts} due ${o.dueWorkouts === 1 ? 'workout' : 'workouts'}` : '' },
    { key: 'forms', label: 'Forms returned', value: o ? `${o.formsReturned}/${o.formsSent}` : '–', sub: `Sent ${inThese(period)}` },
    { key: 'prs', label: 'New PRs', value: o ? String(o.newPrs) : '–', sub: 'Lifts improved' },
  ] as const;
  return (
    <div className={styles.tiles} aria-busy={o === null}>
      {tiles.map((t) => (
        <button
          key={t.key}
          type="button"
          className={styles.tile}
          data-overview-tile={t.key}
          onClick={() => onOpen(t.key)}
          // No aria-label: the name is the tile's own text (number, full label, line under it), so what a voice-control
          // user sees is what they can say (axe label-content-name-mismatch); aria-haspopup says it opens the breakdown.
          aria-haspopup="dialog"
        >
          <span className={styles.tileValue}>
            {ICONS[t.key]}
            {t.value}
          </span>
          <span className={styles.tileLabel}>
            {'short' in t ? (
              <>
                {/* Phones show the short label (so both tile rows are one line); screen readers always hear the full one. */}
                <span className={styles.tileLong}>{t.label}</span>
                <span className={styles.tileShort} aria-hidden="true">
                  {t.short}
                </span>
              </>
            ) : (
              t.label
            )}
          </span>
          <span className={styles.tileSub}>{t.sub}</span>
        </button>
      ))}
    </div>
  );
}

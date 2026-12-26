'use client';

import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import styles from './builder.module.css';

/** The minutes column runs 0 to 99 (a longer time is still typed: "1:30:00"). */
export const CLOCK_MAX_MINUTES = 99;
/** One row of a column, in px, until it is measured (36 with a mouse, 44 on touch: .clockOption in builder.module.css). */
export const CLOCK_ROW = 36;
const rowOf = (el: HTMLElement) => (el.firstElementChild as HTMLElement | null)?.offsetHeight || CLOCK_ROW;

const MINUTES = Array.from({ length: CLOCK_MAX_MINUTES + 1 }, (_, i) => i);
const SECONDS = Array.from({ length: 60 }, (_, i) => i);

/** A time in seconds as the wheel's two columns. Blank is 0:00; past the last minute, the last minute. */
export function splitClock(seconds: number | null): { minutes: number; seconds: number } {
  const total = Math.max(0, Math.round(seconds ?? 0));
  const minutes = Math.floor(total / 60);
  if (minutes > CLOCK_MAX_MINUTES) return { minutes: CLOCK_MAX_MINUTES, seconds: 0 };
  return { minutes, seconds: total % 60 };
}

export const joinClock = (minutes: number, seconds: number) => minutes * 60 + seconds;

/** The row at the top of a column scrolled to `scrollTop` (rows `row` px tall, `count` of them). */
export function indexAt(scrollTop: number, row: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(scrollTop / row)));
}

/** Rows a column shows: 5, or 3 where there isn't room for 5. The picked row is always the middle one. */
export type ClockRows = 3 | 5;

/**
 * The columns loop (59 → 00, 99 → 0), so the picked row is centred with rows above it even at 0:00: each column holds
 * its values three times over and rests in the middle copy. `wheelTop` is the scrollTop that centres value `i` of the
 * middle copy; `wheelValueAt` reads which value is centred at a scrollTop (in any copy).
 */
export const wheelTop = (i: number, row: number, count: number, rows: ClockRows) => (count + i - (rows - 1) / 2) * row;
export function wheelValueAt(scrollTop: number, row: number, count: number, rows: ClockRows): number {
  const at = Math.min(indexAt(scrollTop, row, count * 3) + (rows - 1) / 2, count * 3 - 1);
  return at % count;
}

/**
 * Where the wheel opens: 5 rows under the box when they fit on screen, else 5 above it, else 3 rows on the side with
 * more room. `below` / `above` are the px free under and over the box; `row` one row's height.
 */
export function placeClock(below: number, above: number, row: number): { rows: ClockRows; side: 'below' | 'above' } {
  const need = (rows: number) => rows * row + 16;
  if (below >= need(5)) return { rows: 5, side: 'below' };
  if (above >= need(5)) return { rows: 5, side: 'above' };
  return { rows: 3, side: below >= above ? 'below' : 'above' };
}

const COPIES = [0, 1, 2] as const;

/** One scrolling column: the picked row sits in the middle band; scrolling or a click picks another. */
function Column({
  label,
  values,
  picked,
  rows,
  onPick,
}: {
  label: string;
  values: readonly number[];
  picked: number;
  rows: ClockRows;
  onPick: (v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const count = values.length;
  // Follows the value (typed in the box, or picked here): the picked row in the middle, in the middle copy.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = wheelTop(values.indexOf(picked), rowOf(el), count, rows);
    if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
  }, [picked, values, count, rows]);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );
  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      className={styles.clockColumn}
      data-rows={rows}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (settle.current) clearTimeout(settle.current);
        // Once the scroll has come to rest on a row (scroll-snap), that row is the pick, and the column moves back to
        // the middle copy (the same rows on screen), so it keeps looping either way.
        settle.current = setTimeout(() => {
          const row = rowOf(el);
          const i = wheelValueAt(el.scrollTop, row, count, rows);
          const home = wheelTop(i, row, count, rows);
          if (Math.abs(el.scrollTop - home) > 1) el.scrollTop = home;
          const v = values[i]!;
          if (v !== picked) onPick(v);
        }, 120);
      }}
    >
      {COPIES.map((copy) =>
        values.map((v) => {
          const text = label.endsWith('seconds') ? String(v).padStart(2, '0') : v;
          // The middle copy is the list a screen reader reads; the copies over and under it are only for the eye.
          return copy === 1 ? (
            <div key={v} role="option" data-value={v} aria-selected={v === picked} className={styles.clockOption} onClick={() => onPick(v)}>
              {text}
            </div>
          ) : (
            <div key={`${copy}-${v}`} aria-hidden="true" className={styles.clockOption} onClick={() => onPick(v)}>
              {text}
            </div>
          );
        }),
      )}
    </div>
  );
}

/**
 * A scroll-wheel picker for an m:ss box (minutes and seconds columns), shown under the box while it has focus (over it
 * when there's no room under). It never takes focus from the box (pointer and mouse presses are kept), so typing still
 * works and wins.
 */
export function ClockWheel({ value, label, onPick }: { value: number | null; label: string; onPick: (seconds: number) => void }) {
  const { minutes, seconds } = splitClock(value);
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ rows: ClockRows; side: 'below' | 'above' }>({ rows: 5, side: 'below' });
  // Measured once as it opens, against the box it hangs from.
  useLayoutEffect(() => {
    const box = ref.current?.parentElement;
    const col = ref.current?.querySelector<HTMLElement>('[role="listbox"]');
    if (!box || !col) return;
    const r = box.getBoundingClientRect();
    setPlace(placeClock(window.innerHeight - r.bottom, r.top, rowOf(col)));
  }, []);
  return (
    <div ref={ref} className={styles.clockWheel} data-testid="clock-wheel" data-no-sheet-pull="" data-side={place.side} onPointerDown={keep} onMouseDown={keep}>
      <Column label={`${label} minutes`} values={MINUTES} picked={minutes} rows={place.rows} onPick={(m) => onPick(joinClock(m, seconds))} />
      <span className={styles.clockColon} aria-hidden="true">
        :
      </span>
      <Column label={`${label} seconds`} values={SECONDS} picked={seconds} rows={place.rows} onPick={(s) => onPick(joinClock(minutes, s))} />
    </div>
  );
}

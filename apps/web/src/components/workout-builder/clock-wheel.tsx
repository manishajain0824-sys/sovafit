'use client';

import { useEffect, useRef } from 'react';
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

/** The row centred in a column scrolled to `scrollTop` (rows `row` px tall, `count` of them). */
export function indexAt(scrollTop: number, row: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(scrollTop / row)));
}

/** One scrolling column: the picked row sits in the middle band; scrolling or a click picks another. */
function Column({ label, values, picked, onPick }: { label: string; values: readonly number[]; picked: number; onPick: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Follows the value (typed in the box, or picked here): the picked row in the middle.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = values.indexOf(picked) * rowOf(el);
    if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
  }, [picked, values]);
  useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);
  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      className={styles.clockColumn}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (settle.current) clearTimeout(settle.current);
        // Once the scroll has come to rest on a row (scroll-snap), that row is the pick.
        settle.current = setTimeout(() => {
          const v = values[indexAt(el.scrollTop, rowOf(el), values.length)]!;
          if (v !== picked) onPick(v);
        }, 120);
      }}
    >
      {values.map((v) => (
        <div
          key={v}
          role="option"
          data-value={v}
          aria-selected={v === picked}
          className={styles.clockOption}
          onClick={() => {
            onPick(v);
            const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const el = ref.current;
            el?.scrollTo({ top: values.indexOf(v) * (el ? rowOf(el) : CLOCK_ROW), behavior: still ? 'auto' : 'smooth' });
          }}
        >
          {label.endsWith('seconds') ? String(v).padStart(2, '0') : v}
        </div>
      ))}
    </div>
  );
}

/**
 * A scroll-wheel picker for an m:ss box (minutes and seconds columns), shown under the box while it has focus. It
 * never takes focus from the box (pointer and mouse presses are kept), so typing still works and wins.
 */
export function ClockWheel({ value, label, onPick }: { value: number | null; label: string; onPick: (seconds: number) => void }) {
  const { minutes, seconds } = splitClock(value);
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  return (
    <div className={styles.clockWheel} data-testid="clock-wheel" onPointerDown={keep} onMouseDown={keep}>
      <Column label={`${label} minutes`} values={MINUTES} picked={minutes} onPick={(m) => onPick(joinClock(m, seconds))} />
      <span className={styles.clockColon} aria-hidden="true">
        :
      </span>
      <Column label={`${label} seconds`} values={SECONDS} picked={seconds} onPick={(s) => onPick(joinClock(minutes, s))} />
    </div>
  );
}

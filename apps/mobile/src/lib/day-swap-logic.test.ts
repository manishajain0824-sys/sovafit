import { describe, expect, it } from 'vitest';
import {
  dayUndoWindowMs,
  dayAt,
  daySwapMessage,
  dragBlock,
  dropBlock,
  dropTargets,
  lockedWorkoutIds,
  swapDays,
  undoDaySwap,
  type DayDragContext,
} from './day-swap-logic';

// Week of Mon 7 Dec 2026; today is Tue 8.
const week = [
  { id: 'mon', scheduledOn: '2026-12-07' as const }, // past
  { id: 'tue', scheduledOn: '2026-12-08' as const }, // today
  { id: 'thu', scheduledOn: '2026-12-10' as const },
  { id: 'fri', scheduledOn: '2026-12-11' as const },
];
const ctx = (over: Partial<DayDragContext> = {}): DayDragContext => ({
  today: '2026-12-08',
  allowSwap: true,
  week,
  locked: new Set(),
  ...over,
});

describe('day drag swap (#50)', () => {
  it('lets two open future days trade places', () => {
    expect(dragBlock('2026-12-10', ctx())).toBeNull();
    expect(dropBlock('2026-12-10', '2026-12-11', ctx())).toBeNull();
    const out = swapDays(week, '2026-12-10', '2026-12-11');
    expect(out.find((w) => w.id === 'thu')?.scheduledOn).toBe('2026-12-11');
    expect(out.find((w) => w.id === 'fri')?.scheduledOn).toBe('2026-12-10');
    expect(out.find((w) => w.id === 'tue')?.scheduledOn).toBe('2026-12-08');
    expect(week.find((w) => w.id === 'thu')?.scheduledOn).toBe('2026-12-10'); // input untouched
  });

  it('lets a workout move onto a rest day, and says so', () => {
    expect(dropBlock('2026-12-10', '2026-12-12', ctx())).toBeNull();
    expect(swapDays(week, '2026-12-10', '2026-12-12').find((w) => w.id === 'thu')?.scheduledOn).toBe('2026-12-12');
    const dow = (d: string) => ({ '2026-12-10': 'Thu', '2026-12-12': 'Sat', '2026-12-11': 'Fri' })[d] ?? d;
    expect(daySwapMessage('2026-12-12', '2026-12-10', week, dow)).toBe('Moved Thu to Sat');
    expect(daySwapMessage('2026-12-10', '2026-12-11', week, dow)).toBe('Swapped Thu and Fri');
  });

  it('keeps a day with a started or done workout, as source or target', () => {
    const locked = lockedWorkoutIds(week, { tue: { kind: 'done' } }, { fri: { status: 'completed' } });
    expect([...locked].sort()).toEqual(['fri', 'tue']);
    expect(dragBlock('2026-12-08', ctx({ locked }))).toBe('done');
    expect(dropBlock('2026-12-10', '2026-12-11', ctx({ locked }))).toBe('done');
    expect(dropBlock('2026-12-10', '2026-12-08', ctx({ locked }))).toBe('done');
  });

  it('keeps past days fixed (#71): not draggable, not a target', () => {
    expect(dragBlock('2026-12-07', ctx())).toBe('past');
    expect(dropBlock('2026-12-10', '2026-12-07', ctx())).toBe('past');
  });

  it('does nothing when the coach switch is off', () => {
    expect(dragBlock('2026-12-10', ctx({ allowSwap: false }))).toBe('switch-off');
    expect(dropBlock('2026-12-10', '2026-12-11', ctx({ allowSwap: false }))).toBe('switch-off');
    expect(dropTargets('2026-12-10', '2026-12-07', ctx({ allowSwap: false }))).toEqual([]);
  });

  it('has nothing to drag on a rest day, and dropping on itself is no swap', () => {
    expect(dragBlock('2026-12-12', ctx())).toBe('empty');
    expect(dropBlock('2026-12-10', '2026-12-10', ctx())).toBe('same-day');
  });

  it('undo is the same trade again and restores the week', () => {
    const swapped = swapDays(week, '2026-12-10', '2026-12-11');
    const u = undoDaySwap({ a: '2026-12-10', b: '2026-12-11' });
    expect(swapDays(swapped, u.a, u.b)).toEqual(week);
    const moved = swapDays(week, '2026-12-10', '2026-12-12');
    expect(swapDays(moved, '2026-12-10', '2026-12-12')).toEqual(week);
  });

  it('lists the highlighted drop targets: today on, rest days too, not the source or past', () => {
    expect(dropTargets('2026-12-10', '2026-12-07', ctx())).toEqual(['2026-12-08', '2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13']);
  });

  it('finds the chip under the finger', () => {
    const boxes = [
      { date: '2026-12-10' as const, x: 0, y: 0, width: 40, height: 60 },
      { date: '2026-12-11' as const, x: 44, y: 0, width: 40, height: 60 },
    ];
    expect(dayAt(50, 30, boxes)).toBe('2026-12-11');
    expect(dayAt(42, 30, boxes)).toBe('2026-12-10');
    expect(dayAt(200, 30, boxes)).toBeNull();
    expect(dayAt(10, 300, boxes)).toBeNull();
  });
  it('keeps the undo bar for 6 s, or 14 s with a screen reader on', () => {
    expect(dayUndoWindowMs(false)).toBe(6000);
    expect(dayUndoWindowMs(true)).toBe(14000);
  });
});

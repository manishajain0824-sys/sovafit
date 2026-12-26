import { describe, expect, it } from 'vitest';
import {
  swapDayWidth,
  swapLineHeight,
  dayUndoWindowMs,
  dayAt,
  daySwapFailure,
  daySwapMessage,
  dayMoveOptions,
  moveOptionDate,
  dragBlock,
  dropBlock,
  dropTargets,
  dayTradeOptions,
  dayTradeWords,
  swapPageDays,
  swapPageIntro,
  tradeBlock,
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
  it('offers the non-drag choices: swap with a day that has a workout, move to a rest day', () => {
    const dow = (d: string) => ({ '2026-12-08': 'Tue', '2026-12-09': 'Wed', '2026-12-10': 'Thu', '2026-12-11': 'Fri', '2026-12-12': 'Sat', '2026-12-13': 'Sun' })[d] ?? 'Mon';
    const opts = dayMoveOptions('2026-12-10', '2026-12-07', ctx(), dow);
    expect(opts.map((o) => o.label)).toEqual(['Swap with Tue', 'Move to Wed', 'Swap with Fri', 'Move to Sat', 'Move to Sun']);
    expect(opts.find((o) => o.label === 'Swap with Fri')?.date).toBe('2026-12-11');
    expect(dayMoveOptions('2026-12-07', '2026-12-07', ctx(), dow)).toEqual([]); // past
    expect(dayMoveOptions('2026-12-10', '2026-12-07', ctx({ allowSwap: false }), dow)).toEqual([]); // switch off
    expect(moveOptionDate('swap:2026-12-11')).toBe('2026-12-11');
    expect(moveOptionDate('magicTap')).toBeNull();
  });

  it('says why a trade failed, and keeps "check your connection" for network errors', () => {
    expect(daySwapFailure({ code: '42501' }, false)).toMatch(/coach has turned off/);
    expect(daySwapFailure({ code: '22023' }, false)).toMatch(/already started or finished/);
    expect(daySwapFailure({ code: '22023' }, true)).toMatch(/Couldn’t undo: one of those days/);
    expect(daySwapFailure({ code: 'PT429', message: 'swap workout days: client_paused' }, true)).toMatch(/paused/);
    expect(daySwapFailure(new Error('Network request failed'), false)).toMatch(/Check your connection/);
    expect(daySwapFailure(new Error('x'), true)).toBe('Couldn’t undo. Check your connection and try again.');
    expect(daySwapFailure(null, false)).toMatch(/Check your connection/);
  });
});

describe('the Swap page: any two raised days trade (MJ, 24 Dec 2026)', () => {
  const dow = (d: string) => ({ '08': 'Tue', '09': 'Wed', '10': 'Thu', '11': 'Fri', '12': 'Sat', '13': 'Sun' })[d.slice(8)] ?? d;

  it('a rest day can be picked up too: the same trade as dragging the workout onto it', () => {
    expect(tradeBlock('2026-12-12', '2026-12-10', ctx())).toBeNull();
    expect(tradeBlock('2026-12-10', '2026-12-12', ctx())).toBeNull();
  });
  it('rest on rest, the same day, a done day, a past day and the switch off trade nothing', () => {
    expect(tradeBlock('2026-12-12', '2026-12-13', ctx())).toBe('empty');
    expect(tradeBlock('2026-12-12', '2026-12-12', ctx())).not.toBeNull();
    expect(tradeBlock('2026-12-10', '2026-12-10', ctx())).toBe('same-day');
    expect(tradeBlock('2026-12-12', '2026-12-11', ctx({ locked: new Set(['fri']) }))).toBe('done');
    expect(tradeBlock('2026-12-11', '2026-12-12', ctx({ locked: new Set(['fri']) }))).toBe('done');
    expect(tradeBlock('2026-12-12', '2026-12-07', ctx())).toBe('past');
    expect(tradeBlock('2026-12-12', '2026-12-10', ctx({ allowSwap: false }))).toBe('switch-off');
  });

  it('raises today and every later day of this week that may trade with it, never next week', () => {
    expect(swapPageDays(ctx({ week: [...week, { id: 'next', scheduledOn: '2026-12-14' }] }))).toEqual({
      raised: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
      pickable: ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
    });
  });
  it('leaves a done day flat', () => {
    expect(swapPageDays(ctx({ locked: new Set(['fri']) })).pickable).not.toContain('2026-12-11');
  });
  it('raises nothing on Sunday, with the switch off, or when today was started', () => {
    const none = { raised: [], pickable: [] };
    expect(swapPageDays(ctx({ today: '2026-12-13', week: [{ id: 'sun', scheduledOn: '2026-12-13' }] }))).toEqual(none);
    expect(swapPageDays(ctx({ allowSwap: false }))).toEqual(none);
    expect(swapPageDays(ctx({ locked: new Set(['tue']) }))).toEqual(none);
  });

  it('after today became a rest day, the days stay raised: only one with a workout can come back to today', () => {
    const moved = week.map((w) => (w.id === 'tue' ? { ...w, scheduledOn: '2026-12-13' as const } : w));
    expect(swapPageDays(ctx({ week: moved }))).toEqual({
      raised: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
      pickable: ['2026-12-10', '2026-12-11', '2026-12-13'],
    });
  });

  it('gives each raised row its screen-reader actions, a rest row only the days with a workout', () => {
    expect(dayTradeOptions('2026-12-08', ctx(), dow).map((o) => o.label)).toEqual(['Move to Wed', 'Swap with Thu', 'Swap with Fri', 'Move to Sat', 'Move to Sun']);
    expect(dayTradeOptions('2026-12-12', ctx(), dow).map((o) => o.label)).toEqual(['Swap with Tue', 'Swap with Thu', 'Swap with Fri']);
    expect(dayTradeOptions('2026-12-08', ctx(), dow)[1].name).toBe('swap:2026-12-10');
  });

  const named = [
    { name: 'Zone 2 Cardio', scheduledOn: '2026-12-08' as const },
    { name: 'Lower', scheduledOn: '2026-12-11' as const },
    { name: 'Pull', scheduledOn: '2026-12-12' as const },
    { name: 'Core', scheduledOn: '2026-12-12' as const },
  ];
  it('says what a picked day does', () => {
    expect(dayTradeWords('2026-12-11', '2026-12-08', named, dow)).toEqual({ button: 'Swap with Fri', line: 'Zone 2 Cardio moves to Fri. Lower moves to today.' });
    expect(dayTradeWords('2026-12-13', '2026-12-08', named, dow)).toEqual({ button: 'Move to Sun', line: 'Zone 2 Cardio moves to Sun. Today becomes a rest day.' });
  });
  it('says only what comes to today when today is a rest day', () => {
    expect(dayTradeWords('2026-12-11', '2026-12-09', named, dow)).toEqual({ button: 'Swap with Fri', line: 'Lower moves to today.' });
  });
  it('names every workout of a day with two, on either side', () => {
    expect(dayTradeWords('2026-12-12', '2026-12-08', named, dow).line).toBe('Zone 2 Cardio moves to Sat. Pull and Core move to today.');
    const two = [{ name: 'Mobility', scheduledOn: '2026-12-08' as const }, ...named];
    expect(dayTradeWords('2026-12-11', '2026-12-08', two, dow).line).toBe('Mobility and Zone 2 Cardio move to Fri. Lower moves to today.');
    expect(dayTradeWords('2026-12-13', '2026-12-08', [{ name: 'Abs', scheduledOn: '2026-12-08' as const }, ...two], dow).line).toBe(
      'Abs, Mobility and Zone 2 Cardio move to Sun. Today becomes a rest day.',
    );
  });
  it('the line under the title', () => {
    expect(swapPageIntro('Zone 2 Cardio')).toBe('Hold a day and drag it onto another to swap them, or pick a workout to do instead of Zone 2 Cardio.');
    expect(swapPageIntro(null)).toBe('Hold a day and drag it onto another to swap them.');
  });
});

describe('swapLineHeight: the room under the Swap page’s button, the same for the sentence and the Undo line', () => {
  it('holds two lines of the sentence, and the Undo line, at the usual sizes', () => {
    expect(swapLineHeight(1)).toBe(36);
    expect(swapLineHeight(1.3)).toBeGreaterThanOrEqual(2 * 18 * 1.3);
  });
  it('at large text holds two lines of words with Undo (44, or its own word’s height) under them', () => {
    for (const scale of [1.64, 2.35, 3.12]) expect(swapLineHeight(scale)).toBeGreaterThanOrEqual(2 * 18 * scale + Math.max(44, 18 * scale + 2));
  });
});

describe('swapDayWidth', () => {
  it('is 52 at the usual sizes and grows with large text ("Today" in bold caption needs about 38 pt at size 1)', () => {
    expect(swapDayWidth(1)).toBe(52);
    expect(swapDayWidth(1.3)).toBe(52);
    for (const scale of [1.64, 1.95, 2.35, 3.12]) expect(swapDayWidth(scale)).toBeGreaterThanOrEqual(38 * scale);
  });
});

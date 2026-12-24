// @vitest-environment jsdom
import type { KeyboardCoordinateGetter } from '@dnd-kit/core';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarRange, type CalendarView, type IsoDate } from '@caltracker/shared';
import type { CalendarItem } from '@/components/calendar/calendar-item';
import { TrainingCalendar, stepDay } from './training-calendar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/clients/c1/training', useSearchParams: () => new URLSearchParams() }));

// Thu 24 Dec 2026, as drawn: Mon done, Tue missed, Wed nothing, today and Sat (two) to do.
const TODAY = '2026-12-24';
const item = (over: Partial<CalendarItem> & { id: string }): CalendarItem => ({ name: 'Upper', programName: null, logId: null, ...over });
const days: Record<IsoDate, CalendarItem[]> = {
  '2026-12-21': [item({ id: 'mon', name: 'Lower', logId: 'l1', preview: { lines: [{ text: '4× Squat · 10', spoken: 'Squat, 4 sets' }], more: 4 } })],
  '2026-12-22': [item({ id: 'tue', name: 'Push' })],
  '2026-12-24': [item({ id: 'thu', name: 'Upper', programName: 'Strength Base' })],
  '2026-12-26': [item({ id: 'sat', name: 'Cardio' }), item({ id: 'sat2', name: 'Mobility' })],
  '2026-12-27': [item({ id: 'log-x', name: 'Beach run', logId: 'l9', addedByClient: true })],
};

let root: Root;
let host: HTMLDivElement;
const calls = { showDay: vi.fn(), add: vi.fn(), pick: vi.fn(), step: vi.fn(), navigate: vi.fn(), drop: vi.fn(), openAdded: vi.fn() };
type Over = { view?: CalendarView; selected?: IsoDate; readOnly?: boolean; days?: Record<IsoDate, CalendarItem[]>; next?: { date: IsoDate; name: string } | null };

function show({ view = '1w', selected = TODAY, readOnly = false, days: shown = days, next = null }: Over = {}) {
  act(() =>
    root.render(
      createElement(TrainingCalendar, {
        clientId: 'c1',
        view,
        range: calendarRange(view, TODAY),
        days: shown,
        today: TODAY,
        selected,
        readOnly,
        next,
        info: null,
        status: '',
        hrefs: { today: '?t', prev: '?p', next: '?n', view: (v: CalendarView) => `?view=${v}` },
        onPickView: calls.pick,
        onStep: calls.step,
        onNavigate: calls.navigate,
        onShowDay: calls.showDay,
        onDropItem: calls.drop,
        onAddToDay: calls.add,
        onOpenAdded: calls.openAdded,
        menuOf: (i: CalendarItem) => createElement('button', { type: 'button', 'aria-label': `Options for ${i.name}` }),
      }),
    ),
  );
}
const day = (date: IsoDate) => host.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)!;
const card = () => host.querySelector<HTMLElement>('[data-selected-day]')!;
const summary = () => host.querySelector('[data-testid="week-summary"]')!;
/** A day's name. The workout's name in it shows from 600 px, as on screen (CSS, so always here). */
const dayLabel = (d: Element) => d.querySelector('[data-day-label]')!.textContent;
const names = (el: Element) => [...el.querySelectorAll('a, button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the days', () => {
  it('names each day with its workout and state, and how many workouts when there are two', () => {
    show();
    expect([...host.querySelectorAll('[data-date]')].map(dayLabel)).toEqual([
      'Mon 21 Dec, Lower, Done',
      'Tue 22 Dec, Push, Missed',
      'Wed 23 Dec, No workouts',
      'Thu 24 Dec, Upper, Planned',
      'Fri 25 Dec, No workouts',
      'Sat 26 Dec, Cardio, Planned, 2 workouts',
      'Sun 27 Dec, Beach run, Done',
    ]);
    expect(day('2026-12-26').querySelector('[data-mark]')!.textContent).toBe('2');
    expect(day('2026-12-21').textContent).toContain('5 exercises');
  });

  it('marks today and the selected day, and picking a day only says which', () => {
    show({ selected: '2026-12-22' });
    expect(day(TODAY).getAttribute('aria-current')).toBe('date');
    expect(day(TODAY).getAttribute('aria-pressed')).toBe('false');
    expect(day('2026-12-22').getAttribute('aria-pressed')).toBe('true');
    click(day('2026-12-26'));
    expect(calls.showDay).toHaveBeenCalledWith('2026-12-26');
  });

  it.each([['2w', 14], ['4w', 28], ['month', 35]] as const)('%s shows %i days with the same names', (view, count) => {
    show({ view });
    expect(host.querySelectorAll('[data-date]')).toHaveLength(count);
    expect(dayLabel(day('2026-12-26'))).toMatch(/^Sat 26 Dec, .+, Planned, 2 workouts$/);
  });

  it('has the view switch, with the one shown marked', () => {
    show();
    const views = host.querySelectorAll('nav[aria-label="Calendar view"] a');
    expect([...views].map((a) => a.textContent)).toEqual(['1 week', '2 weeks', '4 weeks', 'Month']);
    expect(views[0]!.getAttribute('aria-current')).toBe('page');
    expect(host.querySelector('h2')!.textContent).toBe('21 – 27 Dec 2026');
  });
});

describe('Today, ‹ › and the views', () => {
  const tap = (el: Element, over: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...over });
    act(() => void el.dispatchEvent(event));
    return event.defaultPrevented;
  };
  it('say where the coach wants to go and leave opening it to the page (which waits for a save on its way)', () => {
    show();
    const links = [...host.querySelectorAll('nav[aria-label="Calendar view"] a')];
    const today = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Today')!;
    for (const link of [today, host.querySelector('[aria-label="Previous week"]')!, host.querySelector('[aria-label="Next week"]')!, links[1]!]) expect(tap(link)).toBe(true);
    expect(calls.navigate.mock.calls).toEqual([['today'], ['prev'], ['next'], ['2w']]);
    expect(calls.pick).toHaveBeenCalledWith('2w');
    // Opened in a new tab: this page stays where it is.
    calls.navigate.mockClear();
    tap(today, { metaKey: true });
    expect(calls.navigate).not.toHaveBeenCalled();
  });
});

describe('the selected day', () => {
  it("opens and logs today's workout, with its menu and + for another", () => {
    show();
    expect(card().dataset.selectedDay).toBe(TODAY);
    expect(card().querySelector('h3')!.textContent).toBe('Thu 24 Dec, Today');
    expect(names(card())).toEqual(['Add workout to Thu 24 Dec', 'Upper', 'Open: Upper', 'Log session: Upper', 'Options for Upper']);
    expect(card().querySelector('[aria-label="Log session: Upper"]')!.getAttribute('href')).toBe('/clients/c1/log/thu');
    click(card().querySelector('[aria-label="Add workout to Thu 24 Dec"]')!);
    expect(calls.add).toHaveBeenCalledWith(TODAY);
  });

  it('views a done workout, logs a missed one, and only opens a later one', () => {
    show({ selected: '2026-12-21' });
    expect(names(card())).toEqual(['View: Lower', 'Options for Lower']);
    show({ selected: '2026-12-22' });
    expect(names(card())).toEqual(['Open: Push', 'Log session: Push', 'Options for Push']);
    expect(card().textContent).toContain('Missed');
    show({ selected: '2026-12-26' });
    expect(names(card()).filter((n) => /Open|Log/.test(n ?? ''))).toEqual(['Open: Cardio', 'Open: Mobility']);
  });

  it.each([[false, 'Watch live', '/clients/c1/logs/l2', 'In progress'], [true, 'Continue', '/clients/c1/log/thu', 'You’re logging']] as const)(
    'a workout in progress (the coach’s own: %s) offers %s',
    (mine, label, href, chip) => {
      show({ days: { [TODAY]: [item({ id: 'thu', inProgress: true, liveLog: { id: 'l2', mine } })] } });
      expect(card().querySelector(`[aria-label="${label}: Upper"]`)!.getAttribute('href')).toBe(href);
      expect(card().querySelector('[aria-label="Log session: Upper"]')).toBeNull();
      expect(card().textContent).toContain(chip);
      expect(dayLabel(day(TODAY))).toBe('Thu 24 Dec, Upper, In progress');
    },
  );

  it('says what happened to a workout the client added or swapped', () => {
    show({ selected: '2026-12-27' });
    expect(card().textContent).toContain('Added by client');
    expect(names(card())).toEqual(['Add workout to Sun 27 Dec', 'View: Beach run']);
    show({ days: { [TODAY]: [item({ id: 'thu', swapped: true })] } });
    expect(card().textContent).toContain('Swapped by client');
    expect(card().querySelector('[aria-label="Log session: Upper"]')).toBeNull();
    show({ days: { [TODAY]: [item({ id: 'thu', swappedFor: 'Yoga' })] } });
    expect(card().textContent).toContain('Client swapped to Yoga');
  });

  it('with nothing on it says so beside the "+", and on today the next workout', () => {
    const next = { date: '2026-12-26', name: 'Cardio' };
    show({ days: {}, next });
    expect(names(card())).toEqual(['Add workout to Thu 24 Dec', 'Next: Sat 26 · Cardio']);
    click(card().querySelectorAll('button')[1]!);
    expect(calls.showDay).toHaveBeenCalledWith('2026-12-26');
    show({ selected: '2026-12-25', next });
    expect(names(card())).toEqual(['Add workout to Fri 25 Dec']);
    // A past day takes no new workouts.
    show({ selected: '2026-12-23', next });
    expect(names(card())).toEqual([]);
    // Another month's day says so.
    show({ days: {}, next: { date: '2027-01-02', name: 'Cardio' } });
    expect(names(card())[1]).toBe('Next: Sat 2 Jan · Cardio');
  });

  it('opens a workout from anywhere on it but its buttons', () => {
    show();
    click(card().querySelector('[aria-label="Options for Upper"]')!);
    expect(push).not.toHaveBeenCalled();
    click(card().querySelector('li')!);
    expect(push).toHaveBeenCalledWith('/clients/c1/workouts/thu');
  });

  it('is read-only for a past client: only View for what was done', () => {
    show({ readOnly: true, selected: '2026-12-21' });
    expect(names(card())).toEqual(['View: Lower']);
    show({ readOnly: true, next: { date: '2026-12-26', name: 'Cardio' } });
    expect(names(card())).toEqual([]);
    show({ readOnly: true, days: {}, next: { date: '2026-12-26', name: 'Cardio' } });
    expect(names(card())).toEqual([]);
  });
});

describe('the week summary', () => {
  it("counts the week's planned workouts, not those the client added", () => {
    show();
    expect(summary().textContent).toBe('Week summary1 of 5 workouts done20%1 missed · 3 planned');
    expect(summary().querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('1 of 5 workouts done');
  });

  it('does not move for a workout the client added, though its day shows Done', () => {
    const added = item({ id: 'log-y', name: 'Beach run', logId: 'l9', addedByClient: true });
    show({ days: { '2026-12-22': [added], [TODAY]: [item({ id: 'thu' })] } });
    expect(day('2026-12-22').querySelector('[data-mark]')!.getAttribute('data-mark')).toBe('done');
    expect(summary().textContent).toBe('Week summary0 of 1 workout done0%1 planned');
  });

  it('counts a swap not done yet as planned, also on a past day', () => {
    show({ days: { '2026-12-22': [item({ id: 'tue', swappedFor: 'Yoga' })], [TODAY]: [item({ id: 'thu', swappedFor: 'Yoga' })] } });
    expect(summary().textContent).toBe('Week summary0 of 2 workouts done0%2 planned');
  });

  it('counts a swap the client did as done, once', () => {
    // The planned workout stays on its day; what they did instead is its own finished log beside it.
    const instead = item({ id: 'log-z', name: 'Yoga', logId: 'l8', addedByClient: true, swapNote: 'Upper was planned' });
    show({ days: { '2026-12-22': [item({ id: 'tue', swapped: true }), instead], [TODAY]: [item({ id: 'thu' })] } });
    expect(summary().textContent).toBe('Week summary1 of 2 workouts done50%1 planned');
  });

  it("is the selected day's week in the longer views, and says which", () => {
    show({ view: '2w', selected: '2026-12-29' });
    expect(summary().textContent).toBe('Week summaryWeek of the selected day · 28 Dec – 3 JanNothing planned this week');
  });
});

describe('keyboard dragging', () => {
  const rect = (left: number) => ({ left, top: 0, width: 100, height: 100, right: left + 100, bottom: 100 });
  const step = (code: string, over: IsoDate | null) => {
    const context = {
      active: { data: { current: { item: days[TODAY]![0], from: TODAY } } },
      over: over ? { id: `day-${over}` } : null,
      collisionRect: rect(500),
      droppableRects: new Map([[`day-${TODAY}`, rect(300)], ['day-2026-12-25', rect(400)], ['day-2026-12-23', rect(200)]]),
      droppableContainers: new Map([['day-2026-12-23', { disabled: true }]]),
    };
    // Only what stepDay reads of dnd-kit's context.
    return stepDay(new KeyboardEvent('keydown', { code }), { active: 'item-thu', currentCoordinates: { x: 0, y: 0 }, context } as unknown as Parameters<KeyboardCoordinateGetter>[1]);
  };
  it('lands on its own day, then goes a day at a time, never to a past one', () => {
    expect(step('ArrowRight', null)).toEqual({ x: 300, y: 0 });
    expect(step('ArrowRight', TODAY)).toEqual({ x: 400, y: 0 });
    expect(step('ArrowLeft', TODAY)).toBeUndefined();
    expect(step('ArrowDown', TODAY)).toBeUndefined();
    expect(step('KeyA', TODAY)).toBeUndefined();
  });
});

describe('a workout the client added to a coming day', () => {
  const SUN = '2026-12-27';
  const preview = { lines: [{ text: '3× Plank · 45 s', spoken: 'Plank, 3 sets' }, { text: '3× Dead Bug · 10 reps', spoken: 'Dead Bug, 3 sets' }], more: 0 };
  const added = (state: 'ready' | 'blank' | 'deleted', date: IsoDate = SUN) => ({
    ...days,
    [date]: [item({ id: 'a1', name: 'Core', addedByClient: true, added: { state, lines: [] }, ...(state === 'ready' ? { preview } : {}) })],
  });
  const workout = () => card().querySelector<HTMLElement>('[data-calendar-card]')!;

  it('has Open and its menu, and never Edit, Log session or a link to the builder', () => {
    show({ days: added('ready'), selected: SUN });
    expect(names(workout())).toEqual(['Core', 'Open: Core', 'Options for Core']);
    expect(workout().querySelector('a')).toBeNull();
    expect(workout().textContent).toContain('2 exercises · Plank, Dead Bug');
    expect(workout().textContent).toContain('Added by client');
    click(workout().querySelector('[aria-label="Open: Core"]')!);
    expect(calls.openAdded).toHaveBeenCalledTimes(1);
    click(workout());
    expect(calls.openAdded).toHaveBeenCalledTimes(2);
    expect(calls.openAdded.mock.calls[0]![1]).toBe(SUN);
    expect(push).not.toHaveBeenCalled();
  });

  it('is the same on its own day: not tinted, and no Log session', () => {
    show({ days: added('ready', TODAY) });
    expect(names(workout())).toEqual(['Core', 'Open: Core', 'Options for Core']);
    expect(workout().className).not.toMatch(/now/);
  });

  it.each([
    ['blank', 'Exercises come when the client starts it.', true],
    ['deleted', 'The original workout was deleted.', false],
  ] as const)('%s: says so, with no Open; draggable %s', (state, note, draggable) => {
    show({ days: added(state), selected: SUN });
    expect(workout().textContent).toBe(`Core${note}Added by client`);
    expect(names(workout())).toEqual(draggable ? ['Core', 'Options for Core'] : ['Options for Core']);
    click(workout());
    expect(calls.openAdded).not.toHaveBeenCalled();
  });

  it('leaves the week summary as it was', () => {
    show({ days: { ...days, [SUN]: [] }, selected: SUN });
    const before = summary().textContent;
    show({ days: added('ready'), selected: SUN });
    expect(summary().textContent).toBe(before);
    expect(dayLabel(day(SUN))).toBe('Sun 27 Dec, Core, Planned');
  });
});

// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEntry } from './client-calendar';

// The page's saves and refreshes, answered by hand: the server's list after one save can arrive while the next is on
// its way (seen on GitHub: a workout added, then moved at once, jumped back to its old day with its ⋯ menu open).
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Outcome = { ok: true } | { ok: false; code: string };
const server = vi.hoisted(() => ({ move: vi.fn(), swap: vi.fn(), remove: vi.fn() }));
const none = vi.hoisted(() => () => null);
/** The open dialogs' callbacks. */
type Dialogs = { onDelete?: () => void; onPick?: (w: { id: string; name: string }) => void };
const dialogs = vi.hoisted((): Dialogs => ({}));
const catches = vi.hoisted(() => (into: () => object) => (props: object) => {
  Object.assign(into(), props);
  return null;
});
vi.mock('next/navigation', () => ({
  usePathname: () => '/clients/c1/training',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/client-shell-nav', () => ({ navigate: vi.fn() }));
vi.mock('@/lib/history-back', () => ({ useRememberUrl: () => undefined }));
vi.mock('@/lib/use-sheet-on-load', () => ({ useSheetOnLoad: () => undefined }));
vi.mock('@/lib/local-today', () => ({ useLocalToday: () => '2026-12-28', useClientToday: () => '2026-12-28' }));
vi.mock('../../assign/prepare-actions', () => ({ prepareAssignSource: vi.fn() }));
vi.mock('../../workouts/actions', () => ({ exercisePrefs: vi.fn() }));
vi.mock('./actions', () => ({
  moveClientWorkout: server.move,
  swapClientWorkout: server.swap,
  deleteClientWorkout: server.remove,
  scheduleWorkout: vi.fn(),
  clientWorkoutExists: vi.fn(),
  saveToLibrary: vi.fn(),
  saveLoggedToLibrary: vi.fn(),
}));
vi.mock('../../programs/[id]/workout-picker', () => ({ WorkoutPicker: none }));
vi.mock('../../programs/[id]/workout-sheet', () => ({ WorkoutSheet: none }));
vi.mock('@/components/workout-builder/blank-exercises-prompt', () => ({ BlankExercisesDialog: none }));
vi.mock('@/components/assign/assign-to-clients', () => ({ AssignToClientsDialog: none }));
vi.mock('./add-workout-dialog', () => ({ AddWorkoutDialog: none }));
vi.mock('./assign-dialog', () => ({ AssignDialog: none }));
vi.mock('./assignments-panel', () => ({ OnNow: none, ProgramButton: none }));
vi.mock('./calendar-empty-state', () => ({ CalendarEmptyState: none }));
vi.mock('./item-menu', () => ({ DeleteDialog: catches(() => dialogs), ItemMenu: none, LibraryNameDialog: none, MoveDialog: none }));
vi.mock('./swap-dialog', () => ({ SwapDialog: catches(() => dialogs), canSwap: () => true }));
type Menu = { props: { onSwap?: () => void; onDelete: () => void } };
type Shown = { days: Record<string, CalendarEntry[]>; onDropItem: (id: string, date: string) => void; menuOf: (item: CalendarEntry, date: string) => Menu };
const calendar = vi.hoisted((): { now?: Shown } => ({}));
vi.mock('./training-calendar/training-calendar', () => ({
  TrainingCalendar: (props: Shown): ReactNode => {
    calendar.now = props;
    return null;
  },
}));

import { ClientCalendar } from './client-calendar';

type Props = Parameters<typeof ClientCalendar>[0];
const legs = { id: 'w1', name: 'Legs', programName: null, logId: null, date: '2026-12-28' } as CalendarEntry;
const push = { id: 'w2', name: 'Push', programName: null, logId: null, date: '2026-12-30' } as CalendarEntry;
let root: Root;
/** Does it, and lets every answer already given arrive. */
const step = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });
/** The page as the server sends it, with these workouts. */
const page = (entries: CalendarEntry[]) =>
  step(() => {
    root.render(
      createElement(ClientCalendar, {
        client: { id: 'c1', name: 'Quinn Lee', firstName: 'Quinn', removedAt: null } as unknown as Props['client'],
        coachId: 'coach',
        view: '2w',
        from: '2026-12-28',
        entries,
        clientLogs: [],
        assignments: [],
        library: [],
        programs: [],
        upcomingWorkouts: [],
        units: 'metric' as unknown as Props['units'],
        workspaceId: 'ws',
      }),
    );
  });
const now = () => calendar.now!;
/** Every workout on the calendar, as "name day". */
const shown = () => Object.entries(now().days).sort().flatMap(([date, items]) => items.map((i) => `${i.name} ${date}`));
const move = (id: string, date: string) => step(() => now().onDropItem(id, date));
/** A save the test answers itself. */
function held(fn: typeof server.move) {
  let answer!: (o: Outcome) => void;
  fn.mockImplementationOnce(() => new Promise<Outcome>((r) => (answer = r)));
  return (o: Outcome = { ok: true }) => step(() => answer(o));
}

beforeEach(async () => {
  vi.clearAllMocks();
  root = createRoot(document.createElement('div'));
  await page([legs, push]);
});
afterEach(() => step(() => root.unmount()));

describe('a server list that arrives while a move is still saving', () => {
  it('leaves the moved workout on its new day, then follows the server again once the move is saved', async () => {
    const answer = held(server.move);
    await move('w1', '2026-12-29');
    expect(shown()).toEqual(['Legs 2026-12-29', 'Push 2026-12-30']);
    await page([{ ...legs }, { ...push }]);
    expect(shown()).toEqual(['Legs 2026-12-29', 'Push 2026-12-30']);
    await answer();
    expect(shown()).toEqual(['Legs 2026-12-29', 'Push 2026-12-30']);
    // Later the client's own change comes in: the finished move no longer has a say.
    await page([{ ...legs, date: '2026-12-31' }, { ...push }]);
    expect(shown()).toEqual(['Push 2026-12-30', 'Legs 2026-12-31']);
  });

  it('puts the workout back on its old day when the move then fails', async () => {
    const answer = held(server.move);
    await move('w1', '2026-12-29');
    await page([{ ...legs }, { ...push }]);
    await answer({ ok: false, code: 'move_failed' });
    expect(shown()).toEqual(['Legs 2026-12-28', 'Push 2026-12-30']);
    await page([{ ...legs }, { ...push }]);
    expect(shown()).toEqual(['Legs 2026-12-28', 'Push 2026-12-30']);
  });

  it('follows the last of two moves, whichever refresh comes in between', async () => {
    const first = held(server.move);
    await move('w1', '2026-12-29');
    const second = held(server.move);
    await move('w1', '2026-12-31');
    await first();
    await page([{ ...legs, date: '2026-12-29' }, { ...push }]);
    expect(shown()).toEqual(['Push 2026-12-30', 'Legs 2026-12-31']);
    await second();
    await page([{ ...legs, date: '2026-12-31' }, { ...push }]);
    expect(shown()).toEqual(['Push 2026-12-30', 'Legs 2026-12-31']);
  });

  it('does not bring back a workout deleted while its move was saving', async () => {
    held(server.move);
    await move('w1', '2026-12-29');
    server.remove.mockResolvedValue(undefined);
    const item = Object.values(now().days).flat().find((i) => i.id === 'w1')!;
    await step(() => now().menuOf(item, '2026-12-29').props.onDelete());
    await step(() => dialogs.onDelete!());
    await page([{ ...legs }, { ...push }]);
    expect(shown()).toEqual(['Push 2026-12-30']);
  });

  it('keeps a swap still saving, and shows its exercises once the server sends them', async () => {
    const answer = held(server.swap);
    const item = now().days['2026-12-28']![0]!;
    await step(() => now().menuOf(item, '2026-12-28').props.onSwap!());
    await step(() => dialogs.onPick!({ id: 'lib1', name: 'Pull' }));
    await page([{ ...legs }, { ...push }]);
    expect(shown()).toEqual(['Pull 2026-12-28', 'Push 2026-12-30']);
    // The save's own list comes in just before its answer.
    const swapped = { ...legs, name: 'Pull', inLibrary: true } as CalendarEntry;
    await page([swapped, { ...push }]);
    await answer();
    expect(now().days['2026-12-28']![0]).toMatchObject({ name: 'Pull', inLibrary: true });
  });
});

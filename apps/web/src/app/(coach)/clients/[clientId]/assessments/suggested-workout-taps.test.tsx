// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientFlag, CorrectiveChoice, CorrectivePick, MuscleId, StoredMark } from '@caltracker/shared';
import type { AssessmentDetail } from './load';
import { PERSON_RUN_PATHS, clientRunPaths } from './links';

// The Suggested workout screen, tapped: what is saved, and when the assessment is finished.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Outcome = { ok: true } | { ok: false; code: 'assessment_save_failed' | 'assessment_finish_failed' };
const OK: Outcome = { ok: true };
const savePicks = vi.fn<(id: string, picks: CorrectivePick[]) => Promise<Outcome>>();
const finish = vi.fn<(id: string) => Promise<Outcome>>();
const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('./actions', () => ({
  saveAssessmentPicks: (id: string, picks: CorrectivePick[]) => savePicks(id, picks),
  finishAssessment: (id: string) => finish(id),
}));
type Shared = { clientId: string; doc: { id: string; name: string; blocks: { exercises: { exerciseId: string }[] }[] } };
type ShareOutcome = { ok: true } | { ok: false; code: 'any_time_save_failed' | 'any_time_taken_back' };
const shareNew = vi.fn<(input: Shared) => Promise<ShareOutcome>>();
vi.mock('../actions', () => ({ shareNewWorkoutWithoutADay: (input: Shared) => shareNew(input) }));
vi.mock('../../../programs/[id]/workout-sheet', () => ({ WorkoutSheet: () => <div data-testid="builder" /> }));

const { ExercisesView } = await import('./exercises-view');

const choice = (exerciseId: string, name: string, direction: 'over' | 'under', muscleId: MuscleId): CorrectiveChoice => ({
  exerciseId,
  name,
  trackingType: 'reps',
  imageUrl: null,
  direction,
  muscles: [{ muscleId, side: 'L' }],
  dose: { sets: 2, reps: 12, seconds: null, eachSide: true },
  correctiveId: null,
  builtinKey: exerciseId,
  evidence: 'moderate',
});
// The safety rules know all three, so the default picks are roll and side.
const builtins = [choice('roll', 'Calf Raise', 'over', 'calves'), choice('side', 'Side Lying Leg Raise', 'under', 'glute_medius'), choice('step', 'Step-Down', 'under', 'glute_medius')];
const mark = (muscleId: MuscleId, status: 'over' | 'under') => ({ muscleId, side: 'L', status, review: 'confirmed', sources: [] }) as unknown as StoredMark;
const marks = [mark('glute_medius', 'under'), mark('calves', 'over')];
const knee = { id: 'f1', region: 'knee', side: 'L', type: 'pain', status: 'open', note: '', since: '2026-12-01', clientChange: null, coachSeen: true } as unknown as ClientFlag;
const assessment = (status: 'draft' | 'done') => ({ id: 'a1', slot: 'initial', status, tests: [] }) as unknown as AssessmentDetail;
type ViewProps = Parameters<typeof ExercisesView>[0];

let host: HTMLDivElement;
let root: Root;
const replace = vi.fn();
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));
const eventually = (fn: () => void) =>
  act(async () => {
    await vi.waitFor(fn, { timeout: 4000 });
  });
const show = async (over: Partial<ViewProps> = {}) => {
  act(() =>
    root.render(
      <ExercisesView
        client={{ id: 'c1', name: 'John White', firstName: 'John' }}
        paths={PERSON_RUN_PATHS}
        assessment={assessment('draft')}
        marks={marks}
        savedPicks={null}
        coach={[]}
        builtins={builtins}
        labels={{}}
        current
        units={{ weight: 'kg' } as unknown as ViewProps['units']}
        workspaceId="w1"
        prefs={{}}
        flags={[]}
        {...over}
      />,
    ),
  );
  await settle();
};
const tap = async (sel: string, text?: string) => {
  const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => !text || e.textContent?.includes(text));
  if (!el) throw new Error(`nothing to tap: ${sel} ${text ?? ''}`);
  act(() => el.click());
  await settle();
};
const ids = (call: number) => savePicks.mock.calls.at(call)?.[1].map((p) => p.exerciseId).sort();
const rows = () => [...document.querySelectorAll('[data-testid="workout-row"]')].map((r) => r.textContent ?? '');

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
});
beforeEach(() => {
  vi.clearAllMocks();
  savePicks.mockResolvedValue(OK);
  finish.mockResolvedValue(OK);
  shareNew.mockResolvedValue({ ok: true });
  vi.stubGlobal('location', { ...window.location, href: window.location.href, replace });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('Suggested workout, tapped', () => {
  it('only opening a draft saves nothing, nor does leaving it; the main button saves the default picks', async () => {
    await show();
    expect(rows()).toHaveLength(2);
    await tap('[aria-label="Close"]');
    await tap('button', 'Back');
    await new Promise((r) => setTimeout(r, 600)); // longer than the autosave
    expect(savePicks).not.toHaveBeenCalled();
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(replace).toHaveBeenCalledWith('/assessments/run/a1'));
    expect(ids(0)).toEqual(['roll', 'side']);
    expect(savePicks).toHaveBeenCalledTimes(1);
  });

  it('an untouched draft reopened after a new flag: the exercise that now conflicts is gone, and nothing was saved', async () => {
    const both = [choice('step', 'Step-Down', 'under', 'glute_medius'), choice('side', 'Side Lying Leg Raise', 'under', 'glute_medius')];
    await show({ builtins: both });
    expect(rows().join()).toContain('Step-Down');
    act(() => root.unmount());
    expect(savePicks).not.toHaveBeenCalled();
    root = createRoot(host);
    await show({ builtins: both, flags: [knee] });
    expect(rows().join()).not.toContain('Step-Down');
    expect(rows().join()).toContain('Side Lying Leg Raise');
  });

  it('a changed draft reopened after a new flag: the app\'s conflicting pick is gone, the coach\'s stays; the main button keeps that', async () => {
    const saved = (byCoach: boolean): CorrectivePick[] => [
      { muscleId: 'glute_medius', status: 'under', exerciseId: 'side', byCoach: true },
      { muscleId: 'glute_medius', status: 'under', exerciseId: 'step', byCoach },
    ];
    await show({ savedPicks: saved(true), flags: [knee] });
    expect(rows().join()).toContain('Step-Down');
    expect(rows().join()).toContain('Open Left knee pain');
    act(() => root.unmount());
    root = createRoot(host);
    await show({ savedPicks: saved(false), flags: [knee] });
    expect(rows()).toHaveLength(1);
    expect(rows().join()).not.toContain('Step-Down');
    expect(savePicks).not.toHaveBeenCalled();
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(finish).toHaveBeenCalledTimes(1));
    expect(ids(-1)).toEqual(['side']);
  });

  it('a finished assessment keeps its saved exercises, new flag or not', async () => {
    await show({ assessment: assessment('done'), savedPicks: [{ muscleId: 'glute_medius', status: 'under', exerciseId: 'step' }], flags: [knee] });
    expect(rows().join()).toContain('Step-Down');
    expect(savePicks).not.toHaveBeenCalled();
  });

  it('a draft whose every exercise was removed opens empty, not refilled', async () => {
    await show({ savedPicks: [] });
    expect(rows()).toHaveLength(0);
    expect(savePicks).not.toHaveBeenCalled();
  });

  it('Finish without a workout that fails leaves untouched picks saved in place of the empty ones', async () => {
    await show();
    finish.mockResolvedValueOnce({ ok: false, code: 'assessment_finish_failed' });
    await tap('[data-testid="finish-without-workout"]');
    await eventually(() => expect(document.querySelector('[data-error-code="assessment_finish_failed"]')).not.toBeNull());
    expect(ids(-1)).toEqual([]);
    await tap('[aria-label="Close"]');
    await eventually(() => expect(savePicks).toHaveBeenCalledTimes(2));
    expect(ids(-1)).toEqual(['roll', 'side']);
  });

  it('only opening a finished assessment with no workout saves nothing', async () => {
    await show({ assessment: assessment('done') });
    await settle();
    expect(rows()).toHaveLength(2);
    expect(savePicks).not.toHaveBeenCalled();
    // Finish keeps them.
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(replace).toHaveBeenCalledWith('/assessments/run/a1'));
    expect(ids(0)).toEqual(['roll', 'side']);
    expect(finish).not.toHaveBeenCalled();
  });

  it('Swap and Remove change the workout and are saved by themselves', async () => {
    await show({ savedPicks: [{ muscleId: 'calves', status: 'over', exerciseId: 'roll' }, { muscleId: 'glute_medius', status: 'under', exerciseId: 'side' }] });
    expect(savePicks).not.toHaveBeenCalled();
    await tap('[aria-label="Swap Side Lying Leg Raise"]');
    await tap('[data-testid="ex-option"]', 'Step-Down');
    await eventually(() => expect(savePicks).toHaveBeenCalledTimes(1));
    expect(ids(0)).toEqual(['roll', 'step']);
    await eventually(() => expect(document.querySelector('[data-testid="remove-from-workout"]')).toBeNull());
    await tap('[aria-label="Swap Step-Down"]');
    await tap('[data-testid="remove-from-workout"]');
    await eventually(() => expect(savePicks).toHaveBeenCalledTimes(2));
    expect(ids(1)).toEqual(['roll']);
  });

  it('Finish saves the picks first, then finishes; a failed save finishes nothing', async () => {
    savePicks.mockResolvedValue({ ok: false, code: 'assessment_save_failed' });
    await show();
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(savePicks).toHaveBeenCalledTimes(1));
    await settle();
    expect(finish).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    savePicks.mockResolvedValue(OK);
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(replace).toHaveBeenCalledWith('/assessments/run/a1'));
    expect(finish).toHaveBeenCalledTimes(1);
    expect(savePicks.mock.invocationCallOrder.at(-1)!).toBeLessThan(finish.mock.invocationCallOrder[0]!);
  });

  it('a client: the main button finishes and opens the builder, and stays on the page', async () => {
    await show({ paths: clientRunPaths('c1', 'John White') });
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(document.querySelector('[data-testid="builder"]')).not.toBeNull());
    expect(finish).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('Finish without a workout keeps no picks', async () => {
    await show();
    await tap('[data-testid="finish-without-workout"]');
    await eventually(() => expect(replace).toHaveBeenCalledWith('/assessments/run/a1'));
    expect(ids(-1)).toEqual([]);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('Finish without a workout that fails keeps the workout, and the next Finish saves it again', async () => {
    await show();
    finish.mockResolvedValueOnce({ ok: false, code: 'assessment_finish_failed' });
    await tap('[data-testid="finish-without-workout"]');
    await eventually(() => expect(document.querySelector('[data-error-code="assessment_finish_failed"]')).not.toBeNull());
    expect(replace).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
    await tap('[data-testid="suggested-main"]');
    await eventually(() => expect(replace).toHaveBeenCalled());
    expect(ids(-1)).toEqual(['roll', 'side']);
  });
});

describe('Share without a day', () => {
  const john = { paths: clientRunPaths('c1', 'John White') };
  const ask = () => tap('[data-testid="share-without-a-day"]');
  const confirm = () => tap('[data-testid="share-confirm"]');

  it('asks once, then keeps the picks, finishes the assessment, shares them and opens Training', async () => {
    await show(john);
    await ask();
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Share with John without a day?');
    expect(dialog.textContent).toContain('It goes to John\'s phone now. John can start it any time, and it never counts as missed.');
    expect(dialog.textContent).toContain('2 exercises · Calf Raise, Side Lying Leg Raise');
    expect(savePicks).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
    await confirm();
    await eventually(() => expect(push).toHaveBeenCalledWith('/clients/c1/training'));
    expect(ids(0)).toEqual(['roll', 'side']);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(shareNew).toHaveBeenCalledTimes(1);
    const sent = shareNew.mock.calls[0]![0];
    expect(sent.clientId).toBe('c1');
    expect(sent.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))).toEqual(['roll', 'side']);
  });

  it('Cancel changes nothing', async () => {
    await show(john);
    await ask();
    await tap('[role="alertdialog"] button', 'Cancel');
    await settle();
    expect(finish).not.toHaveBeenCalled();
    expect(shareNew).not.toHaveBeenCalled();
  });

  it('a lost answer says so, and Share again sends the same workout; one taken back meanwhile gets a new id', async () => {
    shareNew.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce({ ok: false, code: 'any_time_taken_back' });
    await show(john);
    for (const n of [1, 2, 3]) {
      await ask();
      await confirm();
      await eventually(() => expect(shareNew).toHaveBeenCalledTimes(n));
      if (n < 3) expect(push).not.toHaveBeenCalled();
    }
    const [first, second, third] = shareNew.mock.calls.map((c) => c[0].doc.id);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
    expect(finish).toHaveBeenCalledTimes(1);
    await eventually(() => expect(push).toHaveBeenCalledWith('/clients/c1/training'));
  });

  it('does not share when the assessment could not be finished', async () => {
    finish.mockResolvedValueOnce({ ok: false, code: 'assessment_finish_failed' });
    await show(john);
    await ask();
    await confirm();
    await eventually(() => expect(finish).toHaveBeenCalledTimes(1));
    expect(shareNew).not.toHaveBeenCalled();
  });

  it('is not there for a person who is not in the app, and is off with nothing picked or a former client', async () => {
    await show();
    expect(document.querySelector('[data-testid="share-without-a-day"]')).toBeNull();
    await show({ ...john, current: false });
    expect(document.querySelector('[data-testid="share-without-a-day"]')!.getAttribute('aria-disabled')).toBe('true');
    await ask();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});

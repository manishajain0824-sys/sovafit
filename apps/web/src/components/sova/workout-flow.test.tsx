// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantSwitchWords, editDraft, EditWorkoutArgs, WorkoutDoc } from '@caltracker/shared';
import { countedIds, JORDAN, JORDAN_E, library, lowerDraft, SAM, TODAY } from '@/lib/sova/eval/fixtures';
import type { WorkoutStep } from '@/lib/sova/workout';

const rpc = vi.fn();
const invoke = vi.fn();
const askSova = vi.fn();
const planned = vi.fn();
const messages = vi.fn();
const saveChat = vi.fn<(...a: unknown[]) => Promise<string>>(() => Promise.resolve('saved'));
vi.mock('@/lib/sova/history', () => ({ saveChat: (...a: unknown[]) => saveChat(...a) }));
vi.mock('@/lib/supabase/client', () => {
  const client = { rpc: (...a: unknown[]) => rpc(...a) as unknown, functions: { invoke: (...a: unknown[]) => invoke(...a) as unknown } };
  return { createBrowserSupabase: () => client };
});
vi.mock('next/link', () => ({
  default: ({ href, children, className, onClick }: { href: string; children: React.ReactNode; className?: string; onClick?: (e: React.MouseEvent) => void }) => (
    <a href={href} className={className} onClick={(e) => { onClick?.(e); e.preventDefault(); }}>{children}</a>
  ),
}));
vi.mock('@/lib/sova/loop', () => ({ askSova: (...a: unknown[]) => askSova(...a) as unknown, emptyThread: () => ({ turns: [], clients: [], clientText: false }) }));
vi.mock('@/lib/sova/reads', () => ({ supabaseReads: () => ({ clients: () => Promise.resolve([JORDAN, JORDAN_E, SAM]), messages: (...a: unknown[]) => messages(...a) as unknown }) }));
vi.mock('@/lib/sova/workout-reads', () => ({ supabaseWorkoutReads: () => ({ planned: (...a: unknown[]) => planned(...a) as unknown, lastTrained: () => Promise.resolve(new Map()) }) }));

import { DraftOwner } from '@/lib/use-page-draft';
import { takeFromSova } from '@/lib/sova/builder-handoff';
import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const COACH = '0c000000-0000-4000-8000-000000000009';
const onClose = vi.fn();
let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const text = () => host.textContent ?? '';
const buttons = () => [...host.querySelectorAll('button')];
/** The newest tappable button with these words (or this label). */
const button = (label: string) => buttons().filter((b) => (b.textContent === label || b.getAttribute('aria-label') === label) && !b.matches(':disabled')).at(-1);
const tap = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`no button "${label}" in: ${text()}`);
  act(() => b.click());
  await flush();
};
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the element below
  const set = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const box = () => host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]')!;
const say = async (words: string) => {
  setValue(box(), words);
  act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const answers = (...steps: WorkoutStep[]) => {
  for (const workout of steps) askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: [], views: [], read: [], card: null, error: null, workout } });
};
const draftStep = (more = {}): WorkoutStep => ({ kind: 'draft', draft: lowerDraft(more) });
const revised = (): WorkoutStep => {
  const old = lowerDraft();
  const args = EditWorkoutArgs.parse({
    changes: [
      { action: 'change', row: 3, sets: 4 },
      { action: 'replace', row: 4, exercise: 'Step-up', note: 'Step from the right leg first.' },
      { action: 'remove', row: 6 },
    ],
  });
  const made = editDraft(old.doc, args, library, 'kg', countedIds('4111'));
  if (!made.ok) throw new Error(made.problems.join('\n'));
  return { kind: 'draft', draft: { ...old, doc: made.doc, base: old.doc, marks: made.marks, revised: true } };
};
const sent = () => rpc.mock.calls.filter((c) => c[0] === 'assistant_create_workout').map((c) => c[1] as { p_doc: { id: string; name: string }; p_date: string | null; p_targets: { client_id: string; new_id: string }[] });
const online = (on: boolean) => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => on });
  act(() => void window.dispatchEvent(new Event(on ? 'online' : 'offline')));
};
/** A draft in the chat, then its Confirm card for Thursday 7 January. */
const toConfirm = async () => {
  answers(draftStep());
  await say('Build a lower body workout for Jordan');
  await tap('Pick a day');
  await tap('Thu 7');
  await tap('Next');
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) });
  for (const f of [rpc, invoke, askSova, planned, onClose, messages]) f.mockReset();
  saveChat.mockClear();
  messages.mockResolvedValue([]);
  planned.mockResolvedValue([]);
  rpc.mockResolvedValue({ data: { status: 'assigned' }, error: null });
  Element.prototype.scrollTo = vi.fn();
  window.sessionStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DraftOwner userId={COACH}><SovaPanel open workspaceId={WS} units="kg" onClose={onClose} /></DraftOwner>));
  await flush();
});
afterEach(() => {
  online(true);
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('Sova workout card: from a draft to the client’s day', () => {
  it('a sore place the client wrote about is a note for the coach only: not in the next question, nor in the saved chat', async () => {
    messages.mockResolvedValue([{ from: 'client', at: `${TODAY}T08:00:00Z`, text: 'Left wrist was a bit sore on the lunges.' }]);
    answers(draftStep(), revised());
    await say('Build a lower body workout for Jordan');
    expect(text()).toContain('Jordan mentioned a sore left wrist in a message: check the exercises');
    expect(messages).toHaveBeenCalledWith(JORDAN.id);
    await say('Make it shorter');
    expect(askSova).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(askSova.mock.calls)).not.toMatch(/sore|wrist/i);
    expect(saveChat).toHaveBeenCalled();
    expect(JSON.stringify(saveChat.mock.calls)).not.toMatch(/sore|wrist/i);
  });

  it('a draft for two clients reads no messages', async () => {
    answers(draftStep({ clients: [JORDAN, SAM] }));
    await say('Build a lower body workout for Jordan and Sam');
    expect(text()).toContain('Draft workout');
    expect(messages).not.toHaveBeenCalled();
  });

  it('the last use of the day: the draft stays, Sova says it was the last, and the card still saves', async () => {
    answers(draftStep());
    const given = (await askSova()) as object;
    askSova.mockReset();
    askSova.mockResolvedValueOnce({ ...given, quota: { limit: 120, left: 0, reached: 'coach_day', resetsAt: '2027-01-06T00:00:00Z' } });
    await say('Build a lower body workout for Jordan');
    expect(text()).toContain('That’s all 120 uses for today.');
    await tap('Pick a day');
    await tap('Thu 7');
    await tap('Next');
    await tap('Confirm');
    expect(sent()).toHaveLength(1);
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('draft, day, Confirm, done: one write, and no card tap asks the model or counts a question', async () => {
    await toConfirm();
    expect(text()).toContain('To Jordan ParkThursday 7 January');
    expect(text()).toContain('Nothing is saved or assigned until you press Confirm.');
    expect(sent()).toHaveLength(0);
    await tap('Confirm');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ p_workspace: WS, p_date: '2027-01-07', p_targets: [{ client_id: JORDAN.id }] });
    expect(text()).toContain('✓ Assigned to Jordan for Thursday 7 January.');
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([`/workouts/${sent()[0]!.p_doc.id}`, `/clients/${JORDAN.id}/training?from=2027-01-07`]);
    await tap('Add another day');
    expect(button('Thu 7')).toBeUndefined(); // already given that day
    await tap('Any day');
    expect(text()).toContain('Any day · Jordan picks when');
    expect(text()).toContain('Already in your workout library.');
    await tap('Confirm');
    await tap('Give it to more clients');
    act(() => host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]!.click());
    await tap('Pick a day');
    await tap('Fri 8');
    await tap('Next');
    expect(text()).toContain('To Sam Lee');
    await tap('Confirm');
    expect(sent().map((s) => [s.p_date, s.p_targets[0]!.client_id])).toEqual([['2027-01-07', JORDAN.id], [null, JORDAN.id], ['2027-01-08', SAM.id]]);
    expect(new Set(sent().map((s) => s.p_doc.id)).size).toBe(1);
    expect(askSova).toHaveBeenCalledTimes(1); // the first question only
    expect(invoke.mock.calls.filter(([, o]) => (o as { method: string }).method !== 'GET')).toEqual([]); // reading the count uses nothing
  });

  it('exact words about the open draft need no model, and a typed yes never confirms', async () => {
    await toConfirm();
    await say('Any day instead');
    expect(text()).toContain('Any day · Jordan picks when');
    expect(askSova).toHaveBeenCalledTimes(1);
    askSova.mockResolvedValue({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: ['Press Confirm on the card.'], views: [], read: [], card: null, error: null } });
    await say('yes');
    await say('confirm');
    expect(sent()).toHaveLength(0);
  });
});

describe('MF1: older cards switch off', () => {
  it('a newer draft, another day, and a confirmed card each leave the old one inert with a quiet line', async () => {
    await toConfirm();
    expect([...host.querySelectorAll('fieldset')].map((f) => f.disabled)).toEqual([true, true, false]);
    await say('Any day instead');
    const old = host.querySelectorAll('fieldset')[2]!;
    expect(old.disabled).toBe(true);
    expect(old.textContent).toContain('Replaced by “Any day”');
    await tap('Confirm');
    expect(host.querySelectorAll('fieldset')[3]!.textContent).toContain('Confirmed');
    expect(buttons().filter((b) => b.textContent === 'Confirm' && !b.matches(':disabled'))).toHaveLength(0);
    answers(draftStep());
    await say('Build it again with 3 moves');
    answers(revised());
    await say('Swap the lunge');
    expect(text()).toContain('Replaced by a newer draft');
    expect(host.querySelectorAll('a[href="/workouts/new"]')).toHaveLength(1);
  });

  it('answer chips fill the write box, and stay selected but dead once answered', async () => {
    answers({ kind: 'ask', question: 'How long is the session, and what equipment?', rows: [['30 min', '45 min'], ['Full gym', 'Dumbbells only']] }, draftStep());
    await say('Build a workout for Jordan');
    await tap('30 min');
    await tap('45 min');
    await tap('Full gym');
    expect(box().value).toBe('45 min, Full gym');
    expect(askSova).toHaveBeenCalledTimes(1);
    await say(box().value);
    const chip = buttons().find((b) => b.textContent === '45 min')!;
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.matches(':disabled')).toBe(true);
    expect(text()).toContain('Answered');
    expect(text()).not.toContain('Replaced by a newer draft');
  });
});

describe('MF2: every state of Confirm', () => {
  it('working: one press only, busy for screen readers, and × keeps it going', async () => {
    await toConfirm();
    let finish: (v: unknown) => void = () => {};
    rpc.mockReturnValue(new Promise((r) => (finish = r)));
    const b = button('Confirm')!;
    act(() => { b.click(); b.click(); });
    expect(text()).toContain('One moment. The button can’t be pressed twice.');
    expect(b.textContent).toBe('Assigning…');
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('aria-busy')).toBe('true');
    await tap('New chat');
    expect(text()).toContain('Assigning…');
    await tap('Close Sova');
    expect(onClose).toHaveBeenCalledTimes(1);
    finish({ data: { status: 'assigned' }, error: null });
    await flush();
    expect(sent()).toHaveLength(1);
    expect(text()).toContain('Assigned to Jordan');
  });

  it('refused: nothing changed, and Try again sends the same ids', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await tap('Confirm');
    expect(text()).toContain('Couldn’t save or assign. Nothing changed.');
    expect(text()).not.toContain('Also saved to your workout library.');
    await tap('Try again');
    expect(sent()[1]).toEqual(sent()[0]);
    expect(text()).toContain('Assigned to Jordan');
  });

  it('already in the library but this assignment fails: says exactly that', async () => {
    await toConfirm();
    await tap('Confirm');
    await tap('Add another day');
    await tap('Any day');
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await tap('Confirm');
    expect(text()).toContain('Saved to your library, but not assigned to Jordan.');
  });

  it('no answer: never claims nothing happened, also after Cancel', async () => {
    await toConfirm();
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await tap('Confirm');
    expect(text()).toContain('it may or may not have gone through');
    expect(text()).not.toContain('Nothing changed');
    await tap('Cancel');
    expect(text()).not.toContain('Cancelled. Nothing saved.');
    expect(text()).toContain('it may have been assigned');
  });

  it('offline: Confirm waits and says why', async () => {
    await toConfirm();
    online(false);
    expect(text()).toContain('You’re offline. Confirm works when you’re back.');
    expect(button('Confirm')).toBeUndefined();
    online(true);
    expect(button('Confirm')).toBeDefined();
  });

  it('a client switched Sova off meanwhile: nothing assigned, and they leave the card', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: { status: 'off', off: [JORDAN.id] }, error: null });
    await tap('Confirm');
    expect(text()).toContain(assistantSwitchWords.answer('Jordan'));
    expect(text()).toContain('Nothing was saved or assigned.');
    expect(button('Confirm')).toBeUndefined();
    expect(button('Try again')).toBeUndefined();
  });

  it('the day passed meanwhile: pick another', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', hint: 'past_day' } });
    await tap('Confirm');
    expect(text()).toContain('This day has passed. Pick another day.');
    await tap('Pick a day');
    expect(button('Next')).toBeDefined();
  });

  it('Cancel saves nothing and the draft can come back', async () => {
    await toConfirm();
    await tap('Cancel');
    expect(text()).toContain('Cancelled. Nothing saved.');
    expect(sent()).toHaveLength(0);
    await tap('Show the draft again');
    expect(button('Pick a day')).toBeDefined();
  });

  it('changed after it was saved: a new workout, the saved one stays as it is', async () => {
    await toConfirm();
    await tap('Confirm');
    answers({ kind: 'draft', draft: { ...(revised() as Extract<WorkoutStep, { kind: 'draft' }>).draft, sent: JSON.stringify(lowerDraft().doc), saved: true } });
    await say('Swap the lunge');
    await say('Friday');
    await tap('Confirm');
    expect(sent()[1]!.p_doc.id).not.toBe(sent()[0]!.p_doc.id);
    expect(sent()[1]!.p_doc.name).toBe(sent()[0]!.p_doc.name);
  });
});

describe('MF3 to MF5: what the coach checks', () => {
  it('Confirm lists every exercise and every note the client will see', async () => {
    answers(revised());
    await say('Swap the lunge for Jordan');
    await say('Thursday');
    const card = [...host.querySelectorAll('fieldset')].at(-1)!.textContent;
    for (const words of ['Jordan will see these notes', 'Easy on the left knee today.', 'Step-up: Step from the right leg first.', 'Bike, easy', 'Romanian deadlift', 'Leg press', 'Also saved to your workout library.']) expect(card).toContain(words);
  });

  it('marks each change of Sova’s, folds what did not change, and Undo brings the old draft back', async () => {
    answers(revised());
    await say('Swap the lunge');
    expect(text()).toContain('Warm-up unchanged (2 exercises)');
    expect(text()).toContain('Romanian deadliftChanged');
    expect(text()).toContain('Step-upReplaces Reverse lunge');
    expect(text()).toContain('Removed: Plank');
    expect(text()).not.toContain('Glute bridge');
    act(() => buttons().find((b) => b.textContent?.startsWith('Warm-up unchanged'))!.click());
    expect(text()).toContain('Glute bridge');
    await tap('Undo changes');
    expect(text()).toContain('Reverse lunge');
    expect(text()).toContain('Plank');
    expect(text()).not.toContain('Changed');
    expect(button('Change')).toBeDefined();
  });

  it('edits by hand: steppers, a typed number, a note, remove; Undo takes them back', async () => {
    answers(draftStep());
    await say('Build one for Jordan');
    act(() => buttons().find((b) => b.textContent?.startsWith('Romanian deadlift'))!.click());
    await tap('Sets, 3, increase');
    await tap('Weight, 40 kg, type a number');
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Weight"]')!;
    setValue(field, '42.5');
    act(() => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    setValue(host.querySelector('textarea')!, 'Slow on the way down');
    await tap('Done');
    expect(text()).toContain('4 × 8 · 42.5 kg');
    act(() => buttons().find((b) => b.textContent?.startsWith('Leg press'))!.click());
    await tap('Remove exercise');
    expect(text()).toContain('5 exercises');
    await tap('Undo changes');
    expect(text()).toContain('6 exercises');
    expect(text()).toContain('3 × 8 · 40 kg');
  });
});

describe('MF6: leaving with a draft open', () => {
  it('×, + and Escape ask first; Keep editing keeps it, Discard drops it', async () => {
    answers(draftStep());
    await say('Build one for Jordan');
    await tap('Close Sova');
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain('Discard this draft?');
    expect(text()).toContain('carries your changes over, still unsaved.');
    await tap('Keep editing');
    expect(text()).not.toContain('Discard this draft?');
    expect(button('Pick a day')).toBeDefined();
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(text()).toContain('Discard this draft?');
    expect(onClose).not.toHaveBeenCalled();
    await tap('Keep editing');
    await tap('New chat');
    await tap('Discard');
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain('Hi, I’m Sova');
  });

  it('nothing to lose: closes straight away', async () => {
    await toConfirm();
    await tap('Confirm');
    await tap('Close Sova');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Open in the builder hands over the draft as edited, once, to this coach only', async () => {
    answers(draftStep());
    await say('Build one for Jordan');
    act(() => buttons().find((b) => b.textContent?.startsWith('Romanian deadlift'))!.click());
    await tap('Sets, 3, increase');
    act(() => host.querySelector<HTMLAnchorElement>('a[href="/workouts/new"]')!.click());
    const doc = takeFromSova(COACH)!;
    expect(WorkoutDoc.safeParse(doc).success).toBe(true);
    expect(doc.name).toBe('Lower body, knee friendly');
    expect(doc.id).not.toBe(lowerDraft().doc.id);
    expect(doc.blocks.flatMap((b) => b.exercises).find((e) => e.exerciseName === 'Romanian deadlift')!.sets).toHaveLength(4);
    expect(takeFromSova(COACH)).toBeNull();
  });
});

describe('MF7 and MF8: days', () => {
  it('tap targets are at least 44px', () => {
    const css = readFileSync(join(__dirname, 'workout.module.css'), 'utf8');
    expect(css).toMatch(/\.day \{ min-height: 48px/);
    expect(css).toMatch(/\.round \{ width: 44px; height: 44px/);
    expect(css).toMatch(/\.value \{ min-width: 44px; min-height: 44px/);
    expect(css).toMatch(/\.btns button \{ min-height: 44px/);
    expect(css).toMatch(/\.chip::after \{[^}]*inset: -6px 0/);
  });

  it('a day with a workout has a dot and a warning; past days say why; Earlier stops at this week', async () => {
    planned.mockImplementation((_c: string, from: string, to: string) => Promise.resolve([{ date: '2027-01-06', name: 'Upper body' }].filter((w) => w.date >= from && w.date <= to)));
    answers(draftStep());
    await say('Build one for Jordan');
    await tap('Pick a day');
    expect(button('‹ Earlier')).toBeUndefined();
    expect(button('Next')).toBeUndefined();
    await tap('Mon 4, this day has passed');
    expect(text()).toContain('This day has passed');
    expect(button('Next')).toBeUndefined();
    await tap('Later ›');
    await tap('‹ Earlier');
    await tap('Wed 6, has a workout');
    await tap('Next');
    expect(text()).toContain('Jordan already has Upper body on Wednesday. This adds a second workout.');
    expect(button('Confirm')).toBeDefined();
  });

  it('Back returns to the draft', async () => {
    answers(draftStep());
    await say('Build one for Jordan');
    await tap('Pick a day');
    await tap('Back');
    expect(text()).not.toContain('Which day should');
    expect(button('Pick a day')).toBeDefined();
  });
});

describe('MF9: who and what', () => {
  it('two clients with one name: the pick changes the draft here, without the model', async () => {
    answers({ kind: 'which', typed: 'Jordan', people: [{ client: JORDAN, line: 'Last trained Monday' }, { client: JORDAN_E, line: 'Last trained 12 days ago' }], draft: lowerDraft(), replaces: JORDAN.id });
    await say('Build one for Jordan');
    expect(text()).toContain('Two clients are called Jordan. Which one?');
    act(() => buttons().find((b) => b.textContent?.startsWith('Jordan Ellis'))!.click());
    await flush();
    expect(askSova).toHaveBeenCalledTimes(1);
    await say('Thursday');
    expect(text()).toContain('To Jordan Ellis');
  });

  it('a name picked before there is a draft goes back to Sova (the one card tap that asks the model)', async () => {
    answers({ kind: 'nobody', typed: 'Jordy', draft: null }, draftStep());
    await say('Build one for Jordy');
    expect(text()).toContain('I can’t find a client called Jordy. Pick from your clients.');
    await tap('Show my clients');
    expect(askSova).toHaveBeenCalledTimes(1);
    act(() => buttons().find((b) => b.textContent?.startsWith('Jordan Park'))!.click());
    await flush();
    expect(askSova).toHaveBeenCalledTimes(2);
    expect((askSova.mock.calls[1]![0] as { question: string }).question).toBe(`I mean Jordan Park, client id ${JORDAN.id}.`);
    expect(text()).not.toContain(JORDAN.id);
  });

  it('an exercise the library does not have: pick another or open the library', async () => {
    answers({ kind: 'missing', name: 'Nordic curl' });
    await say('Add Nordic curls');
    expect(text()).toContain('Nordic curl isn’t in your library.');
    expect(host.querySelector('a[href="/exercises"]')).not.toBeNull();
    await tap('Pick another');
    expect(box().value).toBe('Instead of Nordic curl, use ');
  });
});

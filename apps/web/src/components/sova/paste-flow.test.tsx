// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantSwitchWords } from '@caltracker/shared';
import { JORDAN, JORDAN_E, library, MAYA, SAM, TODAY } from '@/lib/sova/eval/fixtures';

const rpc = vi.fn();
const invoke = vi.fn();
const askSova = vi.fn();
const planned = vi.fn();
const clients = vi.fn();
const off = vi.fn();
vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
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
vi.mock('@/lib/sova/reads', () => ({ supabaseReads: () => ({ clients: () => clients() as unknown, off: () => off() as unknown }) }));
vi.mock('@/lib/sova/workout-reads', () => ({ supabaseWorkoutReads: () => ({ library: () => Promise.resolve(library), planned: (...a: unknown[]) => planned(...a) as unknown, lastTrained: () => Promise.resolve(new Map()) }) }));

import { takeFromSova } from '@/lib/sova/builder-handoff';
import { DraftOwner } from '@/lib/use-page-draft';
import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const COACH = '0c000000-0000-4000-8000-000000000009';
const onClose = vi.fn();
let host: HTMLDivElement;
let root: Root;
let status: Record<string, unknown>;

const flush = () => act(async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); });
const text = () => host.textContent ?? '';
const every = (label: string) => [...host.querySelectorAll('button')].filter((b) => b.textContent === label || b.getAttribute('aria-label') === label);
const button = (label: string) => every(label).filter((b) => !b.matches(':disabled')).at(-1);
const tap = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`no button "${label}" in: ${text()}`);
  act(() => b.click());
  await flush();
};
/** A radio, tick or row that starts with these words. */
const choose = async (words: string) => {
  const b = [...host.querySelectorAll('button')].filter((x) => x.textContent.replace(/^✓/, '').startsWith(words) && !x.matches(':disabled')).at(-1);
  if (!b) throw new Error(`nothing starts with "${words}" in: ${text()}`);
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
const line = () => host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]');
const notes = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Workout notes"]');
const submit = async () => {
  act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const paste = async (words: string) => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: () => words } });
  act(() => void line()!.dispatchEvent(e));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return e;
};
/** Pastes notes and sends them. */
const send = async (words: string) => {
  await paste(words);
  await submit();
};
const sent = () => rpc.mock.calls.filter((c) => c[0] === 'assistant_create_workout').map((c) => c[1] as { p_doc: { id: string; name: string }; p_date: string | null; p_targets: { client_id: string; new_id: string }[] });
/** Calls to the model's door (the proxy), not the count of uses. */
const posts = () => invoke.mock.calls.map((c) => (c[1] as { body?: { messages?: unknown; notes?: unknown } }).body).filter((b) => !!b?.messages);
const used = { limit: 120, left: 0, reached: 'coach_day', resetsAt: '2027-01-06T00:00:00Z' };

const ONE = 'Legs for Jordan Park\nGoblet squat 4x8 @ 20kg, 60s rest\nLeg press 3x10';
const THREE = 'Jordan Park\nDay 1 Push\nPush-up 3x10\nDay 2 Legs\nLeg press 4x6 @ 80kg\nDay 3 Core\nPlank 3x40s';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) });
  for (const f of [rpc, invoke, askSova, planned, onClose, clients, off]) f.mockReset();
  status = { on: true, quota: { limit: 120, left: 50, reached: null, resetsAt: '2027-01-06T00:00:00Z' } };
  invoke.mockImplementation(() => Promise.resolve({ data: status, error: null }));
  clients.mockResolvedValue([JORDAN, JORDAN_E, SAM]);
  off.mockResolvedValue([MAYA]);
  planned.mockResolvedValue([]);
  rpc.mockResolvedValue({ data: { status: 'assigned' }, error: null });
  Element.prototype.scrollTo = vi.fn();
  window.sessionStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await draw();
});
const draw = async (quota?: object) => {
  act(() => root.render(<DraftOwner key={quota ? 'limit' : 'on'} userId={COACH}><SovaPanel open workspaceId={WS} units="kg" onClose={onClose} {...(quota ? { initialQuota: quota as never } : {})} /></DraftOwner>));
  await flush();
};
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('the notes box', () => {
  it('a paste with two lines of sets turns it on and keeps the lines; other pastes and typing never do', async () => {
    expect((await paste('hello\nthere')).defaultPrevented).toBe(false);
    expect(notes()).toBeNull();
    setValue(line()!, 'Bench 4x8 Row 4x8');
    expect(notes()).toBeNull();
    setValue(line()!, '');
    await paste(ONE);
    expect(notes()!.value).toBe(ONE);
    expect(text()).toContain(`${ONE.length} of 6,000`);
  });
  it('the chip opens it, asks nothing, and "Ask a question instead" keeps the text', async () => {
    await tap('Turn my notes into a workout');
    expect(text()).toContain('Paste your notes in the box below. One exercise per line works best.');
    expect(text()).toContain('Lines I can read without AI don’t take a use.');
    setValue(notes()!, 'a\nb');
    await tap('Ask a question instead');
    expect(line()!.value).toBe('a b');
    expect(text()).toContain('Two or more lines with sets and reps turn the box into Workout notes');
    expect(askSova).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
  });
  it('too long: nothing is cut, Send is off and says by how much', async () => {
    await paste(`${ONE}\n${'x'.repeat(7000)}`);
    const over = (notes()!.value.length - 6000).toLocaleString('en-US');
    expect(text()).toContain(`${over} characters too many. Nothing was cut off. Take some out, or paste one week at a time.`);
    expect(every('Send notes')[0]!.disabled).toBe(true);
    await submit();
    expect(text()).not.toContain('Pasted notes');
    await tap('Ask a question instead');
    expect(every('Send question')[0]!.disabled).toBe(true);
    await submit();
    expect(askSova).not.toHaveBeenCalled();
  });
  it('the bubble shows and hides the notes', async () => {
    await send(ONE);
    await tap('Pasted notes3 lines · Show');
    expect(text()).toContain(ONE);
    await choose('Pasted notes');
    expect(text()).not.toContain(ONE);
  });
});

describe('one workout', () => {
  it('draft, day, Confirm, done: one write and no model call', async () => {
    await send(ONE);
    expect(text()).toContain('Here is your draft. Tap an exercise to edit it, or just tell me.');
    expect(text()).toContain('4 × 8 · 20 kg · 60 s rest');
    await tap('Pick a day');
    await tap('Thu 7');
    await tap('Next');
    expect(text()).toContain('To Jordan ParkThursday 7 January');
    expect(sent()).toHaveLength(0);
    await tap('Confirm');
    expect(sent()).toMatchObject([{ p_workspace: WS, p_date: '2027-01-07', p_targets: [{ client_id: JORDAN.id }] }]);
    expect(text()).toContain('✓ 1 workout assigned to Jordan.');
    expect([askSova.mock.calls.length, posts().length]).toEqual([0, 0]);
  });
  it('who: only the two the notes may mean, or someone else; nothing is filled in', async () => {
    await send(ONE.replace(' Park', ''));
    expect(text()).toContain('I read 2 exercises. Your notes say Jordan. Which one?');
    expect(every(`${SAM.name}Client`)).toHaveLength(0);
    await tap('Someone else');
    await choose('Sam Lee');
    expect(text()).toContain('Here is your draft.');
  });
  it('a name that is not in the library: nothing preselected, search, misfits say why, and the sets stay', async () => {
    await send(`${ONE}\nCopenhagens 3x20s`);
    expect(text()).toContain('One name needs you. I won’t guess.');
    expect(text()).toContain('3 × 20 s · not in your library');
    expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
    expect(button('Show the draft')).toBeUndefined();
    await tap('Search my library');
    const search = async (q: string) => {
      setValue(host.querySelector<HTMLInputElement>('input[aria-label="Search my library"]')!, q);
      await act(async () => { await new Promise((r) => setTimeout(r, 170)); });
    };
    await search('zzz');
    expect(text()).toContain('Nothing called “zzz” in your library.');
    await search('glute');
    expect(text()).toContain('Counted in reps, your notes say 20 s');
    await choose('Glute bridge');
    expect(button('Use Glute bridge')).toBeUndefined();
    await search('plank');
    await choose('Plank');
    await tap('Use Plank');
    await tap('Show the draft');
    expect(text()).toContain('You wrote: Copenhagens');
    expect(text()).toContain('You picked');
    expect(text()).toContain('3 × 20 s');
  });
  it('edits in place: steppers, swap and remove; the builder gets the same draft', async () => {
    await send(ONE);
    await choose('Goblet squat');
    expect(text()).toContain('Your notes: Goblet squat 4x8 @ 20kg, 60s rest');
    await tap('Swap');
    setValue(host.querySelector<HTMLInputElement>('input[aria-label="Search my library"]')!, 'dumbbell row');
    await act(async () => { await new Promise((r) => setTimeout(r, 170)); });
    await choose('Dumbbell row');
    await tap('Use Dumbbell row');
    expect(text()).toContain('You wrote: Goblet squat');
    await tap('Done');
    await choose('Leg press');
    await tap('Remove');
    const a = [...host.querySelectorAll('a')].find((x) => x.textContent === 'Open in the builder')!;
    act(() => a.click());
    expect(takeFromSova(COACH)!.blocks.flatMap((b) => b.exercises.map((e) => [e.exerciseName, e.sets.length]))).toEqual([['Dumbbell row', 4]]);
  });
  it('"just tell me" sends the one draft, and the answer replaces the card', async () => {
    await send(ONE);
    askSova.mockImplementationOnce((i: { workout: { draft: { doc: { name: string } } } }) => Promise.resolve({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: [], views: [], read: [], card: null, error: null, workout: { kind: 'draft', draft: { ...i.workout.draft, doc: { ...i.workout.draft.doc, name: 'Short legs' } } } } }));
    setValue(line()!, 'make it shorter');
    await submit();
    const input = askSova.mock.calls[0]![0] as { thread: { turns: unknown[] }; active: string };
    expect(input.active).toBe('workout');
    expect(JSON.stringify(input.thread.turns)).toContain('Pasted notes, 3 lines');
    expect(JSON.stringify(input.thread.turns)).not.toContain('Goblet');
    expect(text()).toContain('Short legs');
    expect(text()).toContain('Replaced by a newer draft');
    expect(every('Pick a day').filter((b) => !b.matches(':disabled'))).toHaveLength(1);
  });
  it('a client who switched Sova off: nothing is sent, the draft opens, and no day can be picked', async () => {
    await send(`${ONE.replace('Jordan Park', 'Maya Torres')}\nthen the usual finisher`);
    expect(text()).toContain('1 line I can’t send');
    await tap('Leave them out');
    expect(text()).toContain(assistantSwitchWords.answer('Maya'));
    expect(button('Pick a day')).toBeUndefined();
    expect(posts()).toHaveLength(0);
  });
});

describe('left-over lines', () => {
  const MORE = `${ONE}\nthen the usual finisher`;
  it('one call, for that client, without the other lines; a line it can’t read either is left out by a tap', async () => {
    await paste(MORE);
    invoke.mockImplementation(() => Promise.resolve({ data: { content: [{ type: 'tool_use', id: 't', name: 'read_note_lines', input: { rows: [{ line: 1, reading: 'unclear' }] } }], stop: 'tool_use', usage: {}, quota: status.quota }, error: null }));
    await submit();
    expect(posts()).toMatchObject([{ notes: { client_id: JORDAN.id }, clients: [JORDAN.id] }]);
    expect(JSON.stringify(posts())).not.toMatch(/Goblet|Jordan/);
    expect(text()).toContain('1 line I couldn’t read');
    await tap('Leave them out');
    expect(text()).toContain('Left out of this workout“then the usual finisher” · couldn’t read it');
  });
  it('no answer: nothing is lost, and "Try again" asks once more', async () => {
    await paste(MORE);
    invoke.mockImplementation(() => Promise.resolve({ data: null, error: new Error('x') }));
    await submit();
    expect(text()).toContain('Sova didn’t answer. Nothing was lost.');
    await tap('Try again');
    expect(posts()).toHaveLength(2);
    expect(every('Try again').filter((b) => !b.matches(':disabled'))).toHaveLength(1); // the old card is closed
  });
  it('no uses left: readable notes still make a draft, other lines wait or are left out, and nothing is asked', async () => {
    status = { on: true, quota: used };
    await draw(used);
    expect(line()!.readOnly).toBe(false); // a day's limit leaves ready answers (drawing free-v1, screen 8)
    await send(ONE);
    expect(text()).toContain('Here is your draft.');
    await send(MORE);
    expect(text()).toContain('I read 2 lines without AI, so your draft is ready.');
    expect(text()).toMatch(/You have no uses left until .*\./);
    expect(text()).toContain('You can still paste other notes:');
    await tap('Leave them out');
    expect(text()).toContain('Left out of this workout');
    expect(posts()).toHaveLength(0);
  });
});

describe('several workouts', () => {
  const toConfirm = async (wednesday = 'Wed 6') => {
    await send(THREE);
    expect(text()).toContain('Your notes have 3 workouts. Which ones do you want?');
    await tap('Make 3 drafts');
    expect(text()).toContain('3 draft workouts · not saved');
    await tap('Pick days');
    expect(button('Next')).toBeUndefined();
    await tap('Tue 5');
    await tap('Next workout');
    await tap(wednesday);
    await tap('Next workout');
    await tap('Any day');
    expect(text()).toContain('Push Tuesday 5 · Legs Wednesday 6 · Core Any day.');
    await tap('Next');
  };
  it('one Confirm, one write each, in order', async () => {
    planned.mockResolvedValue([{ date: '2027-01-06', name: 'Upper body' }]);
    await toConfirm('Wed 6, has a workout');
    expect(text()).toContain('To Jordan ParkTuesday 5 to Wednesday 6 January, and any day');
    expect(text()).toContain('Jordan already has Upper body on Wednesday 6. This adds a second workout.');
    await tap('Confirm 3');
    expect(sent().map((s) => [s.p_doc.name, s.p_date])).toEqual([['Push', '2027-01-05'], ['Legs', '2027-01-06'], ['Core', null]]);
    expect(text()).toContain('✓ 3 workouts assigned to Jordan.');
    expect(text()).toContain('Assigned. This card is closed.');
    expect(button('Confirm 3')).toBeUndefined();
  });
  it('a dropped connection on the last: the rest stay, and trying again sends only that one with the same id', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: { status: 'assigned' }, error: null }).mockResolvedValueOnce({ data: { status: 'assigned' }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'fetch failed', code: '' } });
    await tap('Confirm 3');
    expect(text()).toContain('2 of 3 assigned. Core got no answer.');
    await tap('Try Core again');
    const all = sent();
    expect(all).toHaveLength(4);
    expect(all[3]).toEqual(all[2]);
    expect(text()).toContain('✓ 3 workouts assigned to Jordan.');
  });
  it('a refusal stops there; "Stop here" says what was not saved and keeps the days that were', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: { status: 'assigned' }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'no', code: 'P0001' } });
    await tap('Confirm 3');
    expect(sent()).toHaveLength(2);
    expect(text()).toContain('1 of 3 assigned. Legs and Core were not.');
    await tap('Stop here');
    expect(text()).toContain('✓ 1 workout assigned to Jordan.');
    expect(text()).toContain('Legs, Core are not saved.');
  });
  it('two quick presses write once; a switched-off client stops everything', async () => {
    await toConfirm();
    rpc.mockResolvedValue({ data: { status: 'off', off: [JORDAN.id] }, error: null });
    const b = button('Confirm 3')!;
    act(() => { b.click(); b.click(); });
    await flush();
    expect(sent()).toHaveLength(1);
    expect(text()).toContain(assistantSwitchWords.answer('Jordan'));
  });
  it('the same workouts for one more client: new days, new copies, already in the library', async () => {
    await toConfirm();
    await tap('Confirm 3');
    await tap('Give them to more clients');
    await choose('Sam Lee');
    expect(text()).toContain('Which days should Sam do them?');
    await tap('Any day');
    await tap('Next workout');
    await tap('Any day');
    await tap('Next workout');
    await tap('Any day');
    await tap('Next');
    await tap('Confirm 3');
    const all = sent();
    expect(all).toHaveLength(6);
    expect(all.slice(3).map((s) => s.p_doc.id)).toEqual(all.slice(0, 3).map((s) => s.p_doc.id));
    expect(new Set(all.map((s) => s.p_targets[0]!.new_id)).size).toBe(6);
  });
  it('closing asks first and keeps everything if the coach stays; a cancelled draft can come back', async () => {
    await send(THREE);
    await tap('Make 3 drafts');
    await tap('Close Sova');
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain('Discard these drafts?');
    await tap('Keep editing');
    await tap('Pick days');
    await tap('Back');
    setValue(line()!, 'cancel');
    await submit();
    expect(text()).toContain('Cancelled. Nothing saved.');
    await tap('Show the draft again');
    await tap('Close Sova');
    await tap('Discard');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(askSova).not.toHaveBeenCalled();
  });
});

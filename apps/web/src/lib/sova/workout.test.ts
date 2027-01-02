import { buildAssistantRequest, type AssistantBlock, type AssistantTurn } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { ALEX, JORDAN, JORDAN_E, LOWER_ROWS, MAYA, SAM, TODAY, countedIds, fakeReads, fakeWorkoutReads, lowerDraft } from './eval/fixtures';
import { askSova, emptyThread, type ProxyCall, type SovaThread } from './loop';
import type { SovaReads } from './tools';
import { lastTrainedLine } from './skill-base';
import { soreLine } from './sore';
import type { SovaDraft, WorkoutReads } from './workout';

const call = (id: string, name: string, input: Record<string, unknown>): AssistantBlock => ({ type: 'tool_use', id, name, input });
const text = (t: string): AssistantBlock => ({ type: 'text', text: t });
const BUILD = { name: 'Lower body', client_ids: [JORDAN.id], exercises: LOWER_ROWS };

function ask(question: string, replies: AssistantBlock[][], more: { thread?: SovaThread; reads?: SovaReads; workoutReads?: Partial<WorkoutReads>; draft?: SovaDraft } = {}) {
  const sent: AssistantTurn[][] = [];
  const proxy: ProxyCall = (body) => {
    sent.push(structuredClone(body.messages));
    const content = replies[sent.length - 1];
    if (!content) return Promise.resolve({ ok: false, code: 'provider_unavailable' });
    return Promise.resolve({ ok: true, reply: { stop: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } });
  };
  const run = askSova({
    thread: more.thread ?? emptyThread(),
    question,
    today: TODAY,
    proxy,
    reads: more.reads ?? fakeReads(),
    workout: { reads: fakeWorkoutReads(more.workoutReads), units: 'kg', draft: more.draft ?? null, makeId: countedIds('4001') },
  });
  return run.then((r) => ({ ...r, sent }));
}

describe('asking Sova for a workout', () => {
  it('opens the tools from the coach’s words and ends at the draft: no more model calls', async () => {
    const { answer, thread, sent } = await ask('Build a workout for Jordan', [[call('a', 'find_client', { name: 'Jordan' })], [text('Here it is'), call('b', 'build_workout', BUILD)]]);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[0])).toContain('open_workout_builder');
    expect(answer.texts).toEqual([]); // the card's words are ours
    expect(answer.card).toBeNull();
    expect(answer.workout).toMatchObject({ kind: 'draft', draft: { clients: [JORDAN], revised: false, tainted: false } });
    expect(thread.turns.at(-1)!.role).toBe('assistant');
  });

  it('a chat about something else never loads the tools', async () => {
    const { sent } = await ask('Who needs me today?', [[text('No one.')]]);
    expect(JSON.stringify(sent)).not.toContain('open_workout_builder');
  });

  /** The tools the model would get with these messages. */
  const toolsFor = (messages: AssistantTurn[]) => {
    const built = buildAssistantRequest({ today: TODAY, messages }, { now: new Date(`${TODAY}T12:00:00Z`) });
    if (!built.ok) throw new Error(built.code);
    return built.body.tools.map((t) => t.name);
  };

  it('the tools are open from the first call after Sova asked something, until the workout is built', async () => {
    const one = await ask('Build a workout for Jordan', [[call('a', 'ask_coach', { question: 'How long is it?' })]]);
    const two = await ask('45 min', [[text('And what equipment is there?')]], { thread: one.thread });
    const three = await ask('dumbbells only', [[call('b', 'find_client', { name: 'Jordan' })], [call('c', 'build_workout', BUILD)]], { thread: two.thread });
    for (const { sent } of [one, two, three]) for (const messages of sent) expect(toolsFor(messages)).toContain('build_workout');
    expect(three.answer.workout?.kind).toBe('draft');
  });

  it('every call id in a long chat is different: the provider refuses a repeated one', async () => {
    let thread = emptyThread();
    for (let i = 0; i < 12; i++) {
      const r = await ask('Build a workout for Jordan', [[call(`f${i}`, 'find_client', { name: 'Jordan' })], [call(`b${i}`, 'build_workout', BUILD)]], { thread });
      thread = r.thread;
      const ids = r.sent.at(-1)!.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])) : []));
      expect(new Set(ids).size, `question ${i + 1}`).toBe(ids.length);
    }
  });

  it('bad arguments go back as sentences, and the model can fix them', async () => {
    const { answer, sent } = await ask('Build a workout for Jordan', [[call('a', 'build_workout', { ...BUILD, exercises: [{ exercise: 'Glute brige', sets: 2 }] })], [call('b', 'build_workout', BUILD)]]);
    expect(JSON.stringify(sent[1]!.at(-1))).toContain('Glute bridge');
    expect(answer.workout?.kind).toBe('draft');
  });

  it('a draft sends the current rows, older drafts only as a short note', async () => {
    const one = await ask('Make the deadlift 45 kg', [[call('a', 'edit_workout', { changes: [{ action: 'change', row: 3, weight: '45 kg' }] })]], { draft: lowerDraft() });
    const two = await ask('Lighter again', [[text('ok')]], { draft: lowerDraft(), thread: one.thread });
    const all = JSON.stringify(two.sent[0]);
    expect(all.match(/current_draft/g)).toHaveLength(1);
    expect(all).toContain('An older draft');
  });

  it('marks what Sova changed and keeps the version before it for Undo', async () => {
    const before = lowerDraft();
    const { answer } = await ask('Swap the lunge for step-ups', [[call('a', 'edit_workout', { changes: [{ action: 'replace', row: 4, exercise: 'Step-up' }] })]], { draft: before });
    const step = answer.workout;
    if (step?.kind !== 'draft') throw new Error('no draft');
    expect(step.draft.revised).toBe(true);
    expect(step.draft.base).toEqual(before.doc);
    expect(Object.values(step.draft.marks.exercises)).toEqual(['Replaces Reverse lunge']);
  });
});

describe('who a workout can be for', () => {
  it('a client who switched Sova off: no draft, by name or by id', async () => {
    const named = await ask('Build a workout for Maya', []);
    expect(named.sent).toEqual([]);
    expect(named.answer.views[0]).toMatchObject({ kind: 'off', clientId: MAYA.id });
    const byId = await ask('Build a workout for everyone', [[call('a', 'build_workout', { ...BUILD, client_ids: [JORDAN.id, MAYA.id] })]]);
    expect(byId.answer.workout).toBeUndefined();
    expect(byId.answer.views[0]).toMatchObject({ kind: 'off', clientId: MAYA.id });
  });

  it('a draft for a client who switched off since is not sent to the model', async () => {
    const { sent } = await ask('Make it shorter', [[text('There is no draft.')]], { draft: lowerDraft(), reads: fakeReads([ALEX, SAM], { off: () => Promise.resolve([MAYA, JORDAN]) }) });
    expect(JSON.stringify(sent)).not.toContain('Romanian deadlift');
  });

  it('an id that is not one of the coach’s clients is refused', async () => {
    const { answer, sent } = await ask('Build a workout', [[call('a', 'build_workout', { ...BUILD, client_ids: ['99000000-0000-4000-8000-000000000009'] })], [text('Which client?')]]);
    expect(answer.workout).toBeUndefined();
    expect(JSON.stringify(sent[1]!.at(-1))).toContain('not one of the coach');
  });

  it('asks which Jordan, even when the model picked one itself', async () => {
    const reads = fakeReads([ALEX, JORDAN, JORDAN_E, SAM]);
    const asked = await ask('Build a workout for Jordan', [[call('a', 'find_client', { name: 'Jordan' })]], { reads });
    expect(asked.answer.workout).toEqual({ kind: 'which', typed: 'Jordan', draft: null, people: [{ client: JORDAN, line: 'Last trained yesterday' }, { client: JORDAN_E, line: 'Last trained 12 days ago' }] });
    const picked = await ask('Build a workout for Jordan', [[call('a', 'build_workout', BUILD)]], { reads });
    expect(picked.answer.workout).toMatchObject({ kind: 'which', replaces: JORDAN.id, draft: { clients: [JORDAN] } });
    const clear = await ask('Build a workout for Jordan Park', [[call('a', 'build_workout', BUILD)]], { reads });
    expect(clear.answer.workout?.kind).toBe('draft');
  });

  it('no client by that name, and an exercise that is not in the library', async () => {
    expect((await ask('Build a workout for Jordy', [[call('a', 'find_client', { name: 'Jordy' })]])).answer.workout).toMatchObject({ kind: 'nobody', typed: 'Jordy' });
    const gone = await ask('Build Jordan a workout with nordic curls', [[call('a', 'find_exercises', { names: ['Nordic curl'] })]]);
    expect(gone.answer.workout).toEqual({ kind: 'missing', name: 'Nordic curl' });
  });
});

describe('one client’s data never reaches another', () => {
  it('a note may not name another client unless the coach wrote the name', async () => {
    const notes = { ...BUILD, notes: 'Same as Sam did last week.' };
    const no = await ask('Build a workout for Jordan', [[call('a', 'build_workout', notes)], [text('Sorry.')]]);
    expect(no.answer.workout).toBeUndefined();
    const yes = await ask('Build a workout for Jordan, and note that it is the same as Sam did', [[call('a', 'build_workout', notes)]]);
    expect(yes.answer.workout?.kind).toBe('draft');
  });

  it('with another client’s data in the chat, the draft is written again without it', async () => {
    const thread: SovaThread = { turns: [{ role: 'user', content: 'How is Sam?' }, { role: 'assistant', content: [text('SECRET about Sam')] }], clients: [SAM.id], details: [SAM.id], clientText: true };
    const { answer, sent } = await ask('Build a workout for Jordan', [[call('a', 'build_workout', { ...BUILD, notes: 'from the first try' })], [call('b', 'build_workout', BUILD)]], { thread });
    expect(JSON.stringify(sent[1])).not.toContain('SECRET');
    expect(JSON.stringify(sent[1])).toContain('Build a workout for Jordan');
    const step = answer.workout;
    if (step?.kind !== 'draft') throw new Error('no draft');
    expect(step.draft.doc.notes).toBeNull();
    expect(step.draft.tainted).toBe(false);
  });

  it('a message to someone else never sees the draft on screen', async () => {
    const built = await ask('Build a workout for Jordan', [[call('a', 'build_workout', { ...BUILD, notes: 'SECRET for Jordan' })]]);
    const step = built.answer.workout;
    if (step?.kind !== 'draft') throw new Error('no draft');
    const message = (body: string) => [call(body, 'send_message', { client_id: SAM.id, body })];
    const { answer, sent } = await ask('Something nice for Sam', [message('first'), message('again')], { draft: step.draft });
    expect(JSON.stringify(sent[0])).toContain('SECRET');
    expect(JSON.stringify(sent[1])).not.toContain('SECRET');
    expect(answer.card?.body).toBe('again');
  });

  it('the second try can only be for the same client', async () => {
    const thread: SovaThread = { turns: [], clients: [SAM.id], details: [SAM.id], clientText: false };
    const { answer } = await ask('Build a workout for Jordan', [[call('a', 'build_workout', BUILD)], [call('b', 'build_workout', { ...BUILD, client_ids: [SAM.id] })], [text('x')]], { thread });
    expect(answer.workout).toBeUndefined();
    expect(answer.texts).toEqual(['I couldn’t prepare that card. Try asking again.']);
  });

  it('says when it was written after reading the client’s own messages', async () => {
    const reads = fakeReads(undefined, { messages: () => Promise.resolve([{ from: 'client' as const, at: '2027-01-04T10:00:00Z', text: 'my knee hurts' }]) });
    const { answer } = await ask('Build a workout for Jordan from his messages', [[call('a', 'get_client_messages', { client_id: JORDAN.id })], [call('b', 'build_workout', BUILD)]], { reads });
    expect(answer.workout).toMatchObject({ kind: 'draft', draft: { tainted: true } });
    expect(answer.read).toEqual([JORDAN.id]);
  });
});

it('a failed read is an error for the model, not a crash', async () => {
  const library = vi.fn(() => Promise.reject(new Error('x')));
  const { sent } = await ask('Build a workout for Jordan', [[call('a', 'find_exercises', { names: ['Plank'] })], [text('Try again.')]], { workoutReads: { library } });
  expect(JSON.stringify(sent[1]!.at(-1))).toContain('read_failed');
});

it('says when a client last trained', () => {
  expect([undefined, 0, 1, 3, 12].map((d) => lastTrainedLine(d, TODAY))).toEqual(['No workout for 30+ days', 'Last trained today', 'Last trained yesterday', 'Last trained Saturday', 'Last trained 12 days ago']);
});

describe('what was read for a draft written apart stays with that client', () => {
  const reads = () => fakeReads(undefined, { messages: () => Promise.resolve([{ from: 'client' as const, at: '2027-01-04T18:30:00Z', text: 'I lost my job' }]) });
  const held: SovaThread = { turns: [], clients: [JORDAN.id], details: [], data: [JORDAN.id], clientText: false };
  const workoutFor = (id: string) => [call(`w${id}`, 'build_workout', { ...BUILD, client_ids: [id] })];

  it('a message for Sam from their messages, then a workout for Jordan: written again without Sam', async () => {
    const one = await ask('And for Sam, the usual', [[call('t', 'send_message', { client_id: SAM.id, body: 'x' })], [call('m', 'get_client_messages', { client_id: SAM.id })], [call('r', 'send_message', { client_id: SAM.id, body: 'Sorry about the job.' })]], { reads: reads(), thread: held });
    expect(one.answer.card?.body).toBe('Sorry about the job.');
    expect(one.thread.details).toEqual([SAM.id]);
    const two = await ask('Build a workout for Jordan', [workoutFor(JORDAN.id), workoutFor(JORDAN.id)], { reads: reads(), thread: one.thread });
    expect(two.sent).toHaveLength(2);
    expect(JSON.stringify(two.sent[1])).not.toMatch(/job/);
    expect(two.answer.workout).toMatchObject({ kind: 'draft', draft: { clients: [JORDAN] } });
  });

  it('the same after a workout for Sam that was itself written apart', async () => {
    const one = await ask('Build a workout for Sam', [workoutFor(SAM.id), [call('m', 'get_client_messages', { client_id: SAM.id })], workoutFor(SAM.id)], { reads: reads(), thread: { ...held, details: [JORDAN.id] } });
    expect(one.answer.workout).toMatchObject({ kind: 'draft', draft: { clients: [SAM] } });
    expect(one.thread.details).toEqual([JORDAN.id, SAM.id]);
  });
});

describe('a sore place the client wrote about', () => {
  const messages = vi.fn(() => Promise.resolve([{ from: 'client' as const, at: '2027-01-04T18:30:00Z', text: 'Left knee was a bit sore on the lunges.' }]));

  it('building, asking, changing and the next question never read messages or send a word of them', async () => {
    const reads = fakeReads(undefined, { messages });
    const one = await ask('Build a workout for Jordan', [[call('f', 'find_client', { name: 'Jordan' }), call('q', 'ask_coach', { question: 'How long?' })]], { reads });
    const two = await ask('45 min', [[call('b', 'build_workout', { ...BUILD, client_ids: [JORDAN.id] })]], { reads, thread: one.thread });
    expect(two.answer.workout).toMatchObject({ kind: 'draft', draft: { tainted: false } });
    const three = await ask('Thanks', [[text('Any time.')]], { reads, thread: two.thread });
    expect(JSON.stringify([one.sent, two.sent, three.sent, three.thread, two.answer])).not.toMatch(/knee|sore|lunges\./i);
    expect(messages).not.toHaveBeenCalled();
  });

  it('the coach’s line: recent messages from the client only, and nothing when they can’t be read', async () => {
    expect(await soreLine(messages, JORDAN, TODAY)).toBe('Jordan mentioned a sore left knee in a message: check the exercises');
    const at = (from: 'client' | 'coach', when: string) => () => Promise.resolve([{ from, at: when, text: 'My knee hurts' }]);
    expect(await soreLine(at('client', '2026-12-01T10:00:00Z'), JORDAN, TODAY)).toBeNull();
    expect(await soreLine(at('coach', '2027-01-04T18:30:00Z'), JORDAN, TODAY)).toBeNull();
    expect(await soreLine(() => Promise.reject(new Error('x')), JORDAN, TODAY)).toBeNull();
  });
});

describe('a workout that fills the time', () => {
  it('the number of exercises goes with the length the coach typed, also when typed as an answer', async () => {
    const one = await ask('Make Jordan a 20 minute bodyweight workout', [[call('q', 'ask_coach', { question: 'Any equipment?' })]]);
    expect(JSON.stringify(one.sent[0])).toContain('4 to 5 exercises');
    const two = await ask('none', [[text('ok')]], { thread: one.thread });
    expect(JSON.stringify(two.sent[0]!.slice(-2))).toContain('4 to 5 exercises');
    const other = await ask('Build a workout for Sam', [[text('ok')]], { thread: two.thread });
    expect(JSON.stringify(other.sent[0]!.slice(-2))).not.toContain('4 to 5 exercises');
  });
  it('a name the library does not have gets the closest ones in the same call', async () => {
    const { sent } = await ask('Build a workout for Jordan', [[call('a', 'find_exercises', { names: ['dumbbell romanian deadlift', 'zzz'] })], [text('ok')]]);
    const result = JSON.stringify(sent[1]!.at(-1));
    expect(result).toContain('Romanian deadlift');
    expect(result).toContain('closest');
  });
});

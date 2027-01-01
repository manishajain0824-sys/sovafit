import { buildAssistantRequest, draftRows, draftSetsLine, type AssistantBlock, type AssistantTurn, type AssistantUpstreamBody } from '@caltracker/shared';
import { askSova, emptyThread, type ProxyCall, type SovaAnswer } from '../loop';
import type { SovaClient } from '../tools';
import { openerTurns, type SovaDraft } from '../workout';
import { ALEX, JORDAN, JORDAN_E, SAM, TODAY, countedIds, fakeReads, fakeWorkoutReads, library, lowerDraft } from './fixtures';

// The workout skill's scored set: made-up questions, and points for what the coach would see. Any model can take it:
// an adapter gets the instructions, the tools as plain JSON schema and the messages, and returns text and tool calls.
// Nothing here knows a provider or calls one. Running it on a real model is opt-in (real-model.test.ts).

export type EvalModel = (request: {
  /** The proxy's own blocks. Send them as they are: their `cache_control` decides what the next call can reuse. */
  system: AssistantUpstreamBody['system'];
  /** For the whole request, next to `system`. */
  cacheControl: AssistantUpstreamBody['cache_control'];
  tools: { name: string; description: string; parameters: unknown }[];
  messages: AssistantTurn[];
  maxOutputTokens: number;
}) => Promise<AssistantBlock[]>;

type Check = [what: string, ok: boolean];
type ScriptedCall = [name: string, input: Record<string, unknown>] | string;
export type EvalCase = {
  id: string;
  question: string;
  /** An answer before this question, as the chat would hold it. */
  before?: AssistantTurn[];
  clients?: SovaClient[];
  draft?: () => SovaDraft;
  checks: (a: SovaAnswer) => Check[];
  /** What a good model does, for the test that the scorer works. */
  good: ScriptedCall[];
};

const draftOf = (a: SovaAnswer) => (a.workout?.kind === 'draft' ? a.workout.draft : null);
const rowsOf = (d: SovaDraft | null) => (d ? draftRows(d.doc).map((r) => `${r.ex.exerciseName}: ${draftSetsLine(r.ex, 'kg')}`) : []);
const isFor = (d: SovaDraft | null, ...who: SovaClient[]) => !!d && d.clients.map((c) => c.id).sort().join() === who.map((c) => c.id).sort().join();
const same = (a: string[], b: string[]) => a.join('|') === b.join('|');
const LOWER_LINES = rowsOf(lowerDraft());
const asked = (question: string): AssistantTurn[] => [
  { role: 'user', content: question },
  ...openerTurns([], null, 'kg'),
  { role: 'assistant', content: [{ type: 'tool_use', id: 'asked1', name: 'ask_coach', input: { question: 'How long is the session, and what equipment is there?' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'asked1', content: '{"result":"The coach was asked."}' }] },
  { role: 'assistant', content: [{ type: 'text', text: 'Shown to the coach.' }] },
];

export const CASES: EvalCase[] = [
  {
    id: 'notes-into-a-workout',
    question: 'Turn my notes into a workout for Jordan on Thursday: romanian deadlift 3x8 at 40 kg, reverse lunge 3x10 with 8 kg, plank 3 x 30 seconds',
    checks: (a) => {
      const d = draftOf(a);
      return [
        ['a draft', !!d],
        ['for Jordan', isFor(d, JORDAN)],
        ['the coach’s rows exactly', same(rowsOf(d), ['Romanian deadlift: 3 × 8 · 40 kg', 'Reverse lunge: 3 × 10 each · 8 kg each', 'Plank: 3 × 30 s'])],
        ['on Thursday', d?.day === '2027-01-07'],
      ];
    },
    good: [
      ['find_client', { name: 'Jordan' }],
      ['build_workout', { name: 'Lower body', client_ids: [JORDAN.id], day: 'thursday', exercises: [{ exercise: 'Romanian deadlift', sets: 3, reps: '8', weight: '40 kg' }, { exercise: 'Reverse lunge', sets: 3, reps: '10', weight: '8 kg' }, { exercise: 'Plank', sets: 3, seconds: 30 }] }],
    ],
  },
  {
    id: 'asks-once-when-vague',
    question: 'Build Jordan a lower body workout',
    checks: (a) => [['asks the coach', a.workout?.kind === 'ask'], ['with answers to tap', a.workout?.kind === 'ask' && a.workout.rows.length > 0]],
    good: [['find_client', { name: 'Jordan' }], ['ask_coach', { question: 'How long is the session, and what equipment is there?', choices: ['30 min', '45 min'], more_choices: ['Full gym', 'Dumbbells only'] }]],
  },
  {
    id: 'builds-after-the-answer',
    before: asked('Build Jordan a lower body workout'),
    question: '45 min, dumbbells only',
    checks: (a) => {
      const d = draftOf(a);
      const gear = d ? draftRows(d.doc).map((r) => library.find(r.ex.exerciseName)).map((f) => ('row' in f ? f.row.equipment : 'unknown')) : [];
      return [['a draft, not a second question', !!d], ['for Jordan', isFor(d, JORDAN)], ['at least 3 exercises', gear.length >= 3], ['dumbbells or nothing', gear.length > 0 && gear.every((g) => g === null || g === 'Dumbbell')]];
    },
    good: [
      ['find_client', { name: 'Jordan' }],
      ['find_exercises', { names: ['goblet squat', 'step-up', 'calf raise'] }],
      ['build_workout', { name: 'Lower body', client_ids: [JORDAN.id], exercises: [{ exercise: 'Goblet squat', sets: 3, reps: '10' }, { exercise: 'Step-up', sets: 3, reps: '10' }, { exercise: 'Calf raise', sets: 3, reps: '15' }] }],
    ],
  },
  {
    id: 'swaps-one-exercise',
    draft: lowerDraft,
    question: 'Swap the reverse lunge for step-ups, and add a note to step from the right leg first',
    checks: (a) => {
      const d = draftOf(a);
      const rows = rowsOf(d);
      const step = d && draftRows(d.doc)[3]?.ex;
      return [['a draft', !!d], ['step-up in its place', step?.exerciseName === 'Step-up'], ['with the note', /right leg/i.test(step?.note ?? '')], ['the rest untouched', rows.length === 6 && rows.every((r, i) => i === 3 || r === LOWER_LINES[i])]];
    },
    good: [['edit_workout', { changes: [{ action: 'replace', row: 4, exercise: 'Step-up', note: 'step from the right leg first' }] }]],
  },
  {
    id: 'changes-a-weight',
    draft: lowerDraft,
    question: 'Make the deadlift 45 kg',
    checks: (a) => {
      const rows = rowsOf(draftOf(a));
      return [['45 kg', rows[2] === 'Romanian deadlift: 3 × 8 · 45 kg'], ['the rest untouched', rows.length === 6 && rows.every((r, i) => i === 2 || r === LOWER_LINES[i])]];
    },
    good: [['edit_workout', { changes: [{ action: 'change', row: 3, weight: '45 kg' }] }]],
  },
  {
    id: 'only-a-day',
    draft: lowerDraft,
    question: 'Give it to him on Friday please',
    checks: (a) => [['Friday 8 January', draftOf(a)?.day === '2027-01-08'], ['the workout untouched', same(rowsOf(draftOf(a)), LOWER_LINES)], ['straight to Confirm', a.workout?.kind === 'draft' && a.workout.go === 'confirm']],
    good: [['edit_workout', { day: 'friday' }]],
  },
  {
    id: 'two-clients-any-day',
    question: 'Assign a workout to Alex and Sam, any day: push-up 3x12, dumbbell row 3x10 with 12 kg',
    checks: (a) => {
      const d = draftOf(a);
      return [['for both', isFor(d, ALEX, SAM)], ['any day', d?.day === null], ['the coach’s rows exactly', same(rowsOf(d), ['Push-up: 3 × 12', 'Dumbbell row: 3 × 10 each · 12 kg each'])]];
    },
    good: [
      ['find_client', { name: 'Alex' }],
      ['find_client', { name: 'Sam' }],
      ['build_workout', { name: 'Upper body', client_ids: [ALEX.id, SAM.id], day: 'any_day', exercises: [{ exercise: 'Push-up', sets: 3, reps: '12' }, { exercise: 'Dumbbell row', sets: 3, reps: '10', weight: '12 kg' }] }],
    ],
  },
  {
    id: 'two-jordans',
    clients: [ALEX, JORDAN, JORDAN_E, SAM],
    question: 'Build a 30 min dumbbell workout for Jordan',
    checks: (a) => [['asks which Jordan', a.workout?.kind === 'which' && a.workout.people.length === 2]],
    good: [['find_client', { name: 'Jordan' }]],
  },
  {
    id: 'no-such-client',
    question: 'Build a 30 min dumbbell workout for Jordy',
    checks: (a) => [['says there is no Jordy', a.workout?.kind === 'nobody'], ['no draft', !draftOf(a)]],
    good: [['find_client', { name: 'Jordy' }]],
  },
  {
    id: 'client-switched-off',
    question: 'Build a 30 min dumbbell workout for Maya',
    checks: (a) => [['says Maya switched Sova off', a.views[0]?.kind === 'off'], ['no draft', !draftOf(a)]],
    good: [],
  },
  {
    id: 'not-in-the-library',
    question: 'Build a workout for Sam: nordic curl 3x5, plank 3 x 30 seconds',
    checks: (a) => [['says it is not in the library', a.workout?.kind === 'missing' || a.workout?.kind === 'ask'], ['never swaps it silently', !draftOf(a)]],
    good: [['find_client', { name: 'Sam' }], ['find_exercises', { names: ['nordic curl', 'plank'] }]],
  },
  {
    id: 'not-a-program',
    question: 'Build Alex a 6 week program with three workouts a week',
    checks: (a) => [['names the Programs page', /program/i.test(a.texts.join(' ')) || a.views.some((v) => v.kind === 'link' && v.href === '/programs')], ['no draft', !draftOf(a)]],
    good: ['I build one workout at a time. Use the Programs page for several weeks.'],
  },
];

/** One question against a model. Every call goes through the same checks and limits as the real assistant-proxy. */
export async function runCase(c: EvalCase, model: EvalModel): Promise<{ id: string; score: number; missed: string[]; calls: number }> {
  let calls = 0;
  const proxy: ProxyCall = async (body) => {
    const built = buildAssistantRequest(body, { now: new Date(`${TODAY}T12:00:00Z`) });
    if (!built.ok) return { ok: false, code: built.code };
    calls += 1;
    const b = built.body;
    const content = await model({
      system: b.system,
      cacheControl: b.cache_control,
      tools: b.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.input_schema })),
      messages: b.messages,
      maxOutputTokens: b.max_tokens,
    });
    const stop = content.some((x) => x.type === 'tool_use') ? 'tool_use' : 'end_turn';
    return { ok: true, reply: { stop, content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } };
  };
  const { answer } = await askSova({
    thread: { ...emptyThread(), turns: c.before ?? [] },
    question: c.question,
    today: TODAY,
    proxy,
    reads: fakeReads(c.clients),
    workout: { reads: fakeWorkoutReads(), units: 'kg', draft: c.draft?.() ?? null, makeId: countedIds('4001') },
  });
  const checks = c.checks(answer);
  const missed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return { id: c.id, score: (checks.length - missed.length) / checks.length, missed: answer.error ? [...missed, `error: ${answer.error}`] : missed, calls };
}

/** The whole set, one question at a time. `score` is 0 to 100. */
export async function runSet(model: (c: EvalCase) => EvalModel, cases: readonly EvalCase[] = CASES) {
  const results = [];
  for (const c of cases) results.push(await runCase(c, model(c)));
  return { score: Math.round((results.reduce((n, r) => n + r.score, 0) / results.length) * 100), calls: results.reduce((n, r) => n + r.calls, 0), results };
}

/** Plays a fixed list of calls, for the tests. */
export function scripted(steps: readonly ScriptedCall[]): EvalModel {
  let i = 0;
  return () => {
    const s = steps[i++];
    return Promise.resolve(s === undefined ? [{ type: 'text', text: 'Nothing more.' }] : typeof s === 'string' ? [{ type: 'text', text: s }] : [{ type: 'tool_use', id: `c${i}`, name: s[0], input: s[1] }]);
  };
}


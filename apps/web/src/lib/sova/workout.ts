import {
  AskCoachArgs,
  BuildWorkoutArgs,
  EditWorkoutArgs,
  FindClientArgs,
  FindExercisesArgs,
  clientsNamed,
  draftForModel,
  draftFromArgs,
  editDraft,
  noMarks,
  normalizeSearchText,
  offClientNamed,
  resolveDay,
  sameFirstName,
  stripInvisible,
  trackingTypeLabel,
  workoutProblems,
  type AssistantTurn,
  type DraftMarks,
  type ExerciseLibrary,
  type IsoDate,
  type UnitsLike,
  type WorkoutDoc,
} from '@caltracker/shared';
import { offView, type SovaClient, type SovaView } from './tools';

// Sova's workout skill in the browser (design spec, section 2 item 20): the workout tools' calls become a draft the
// coach checks. Nothing here writes, and no AI provider is known here: a call comes in as a name and plain arguments,
// and leaves as JSON with every rule already applied (packages/shared/src/assistant). The first good draft, question
// or "which client?" ends the coach's question, so a small model has nothing left to get wrong.

export type WorkoutReads = {
  /** The coach's own exercises and the built-in ones. */
  library(): Promise<ExerciseLibrary>;
  /** Days since each client's last finished workout (none in 30 days: not in the map). For the coach's rows only. */
  lastTrained(): Promise<Map<string, number>>;
  /** What one client already has on those days. For the day picker only, never for the model. */
  planned: (clientId: string, from: IsoDate, to: IsoDate) => Promise<{ date: IsoDate; name: string }[]>;
};

export type SovaDraft = {
  doc: WorkoutDoc;
  /** What "Undo changes" goes back to. */
  base: WorkoutDoc;
  marks: DraftMarks;
  /** Sova changed an earlier draft: its changes are marked and untouched sections are folded. */
  revised: boolean;
  clients: SovaClient[];
  /** The day the coach named: a date, null for any day, undefined when none was named. */
  day?: IsoDate | null;
  /** Written after reading a client's messages. */
  tainted: boolean;
  /** The workout as it was when Confirm was last pressed, whether that put it in the library, or no answer came. */
  sent?: string;
  saved?: boolean;
  unsure?: boolean;
  /** The ids' keys already assigned. */
  given?: string[];
  /** The id of each client's copy, by client and day: a retry or a repeat never gives the same thing twice. */
  ids: Record<string, string>;
};

export type WorkoutStep =
  /** `go`: the coach only named a day or a client, so the card for that comes next. */
  | { kind: 'draft'; draft: SovaDraft; go?: 'day' | 'confirm' }
  | { kind: 'ask'; question: string; rows: string[][] }
  /** `replaces`: the client of `draft` the answer takes the place of. */
  | { kind: 'which'; typed: string; people: { client: SovaClient; line: string }[]; draft: SovaDraft | null; replaces?: string }
  | { kind: 'nobody'; typed: string; draft: SovaDraft | null }
  | { kind: 'missing'; name: string };

export type WorkoutInput = { reads: WorkoutReads; units: UnitsLike; draft: SovaDraft | null; makeId?: () => string };

export type SkillResult = { content: string; isError: boolean; clientIds: string[] };
export type WorkoutSkill = {
  run(name: string, input: unknown): Promise<SkillResult>;
  /** Set once the question is answered. */
  step: WorkoutStep | null;
  view: SovaView | null;
};

const first = (name: string) => name.split(' ')[0] || name;

/** "Last trained Monday", for the rows that tell two clients apart. */
export function lastTrainedLine(days: number | undefined, today: IsoDate): string {
  if (days === undefined) return 'No workout for 30+ days';
  if (days <= 0) return 'Last trained today';
  if (days === 1) return 'Last trained yesterday';
  if (days > 6) return `Last trained ${days} days ago`;
  const weekday = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  return `Last trained ${weekday}`;
}

export async function peopleRows(clients: readonly SovaClient[], reads: Pick<WorkoutReads, 'lastTrained'>, today: IsoDate) {
  const last = await reads.lastTrained().catch(() => null);
  return clients.map((client) => ({ client, line: last ? lastTrainedLine(last.get(client.id), today) : 'Client' }));
}

/** Everything in a workout that a client reads, besides exercise names. */
const textsOf = (doc: WorkoutDoc): string[] =>
  [doc.name, doc.notes, ...doc.blocks.flatMap((b) => b.exercises.flatMap((e) => [e.note, ...e.sets.map((s) => s.note)]))].filter((t): t is string => !!t);

const OPEN = 'sova_open_';
const OLD_DRAFT = JSON.stringify({ note: 'An older draft. The current one is below.' });

/**
 * The turns that open the workout tools without asking the model first, holding the draft as it is now (the coach may
 * have changed it by hand). It counts as one of the question's model calls at the proxy.
 */
export function openerTurns(before: AssistantTurn[], draft: SovaDraft | null, units: UnitsLike): AssistantTurn[] {
  // One more than any still in the chat: the provider refuses a repeated id, and old turns are dropped as the chat grows.
  const used = before.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' && b.id.startsWith(OPEN) ? [Number(b.id.slice(OPEN.length))] : [])) : []));
  const id = `${OPEN}${Math.max(0, ...used) + 1}`;
  return [
    { role: 'assistant', content: [{ type: 'tool_use', id, name: 'open_workout_builder', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: openResult(draft, units) }] },
  ];
}
const openResult = (draft: SovaDraft | null, units: UnitsLike) =>
  stripInvisible(
    JSON.stringify(draft ? { current_draft: draftForModel(draft.doc, units), for_clients: draft.clients.map((c) => ({ id: c.id, client_name: c.name })) } : { current_draft: null, note: 'The workout tools are ready.' }),
  );

/** The chat's last question ended with Sova asking the coach something for a workout, so what comes now is the answer. */
export function askedCoach(turns: readonly AssistantTurn[]): boolean {
  const asked = turns.map((t) => t.role === 'user' && typeof t.content === 'string').lastIndexOf(true);
  return turns.slice(asked + 1).some((t) => t.role === 'assistant' && t.content.some((b) => b.type === 'tool_use' && b.name === 'ask_coach'));
}

/** Only the newest draft is worth sending again. */
export const withoutOldDrafts = (turns: AssistantTurn[]): AssistantTurn[] =>
  turns.map((t) =>
    t.role === 'user' && typeof t.content !== 'string' && t.content.some((r) => r.tool_use_id.startsWith(OPEN))
      ? { ...t, content: t.content.map((r) => (r.tool_use_id.startsWith(OPEN) ? { ...r, content: OLD_DRAFT } : r)) }
      : t,
  );

/** What the coach typed in this chat, newest kept, for a draft written again without other clients' data. */
export function coachWords(turns: readonly AssistantTurn[], max: number): string {
  return turns
    .flatMap((t) => (t.role === 'user' && typeof t.content === 'string' ? [t.content] : []))
    .join('\n')
    .slice(-max);
}

export function workoutSkill(
  input: WorkoutInput,
  ctx: { today: IsoDate; readable: SovaClient[]; off: SovaClient[]; words: string; /** Only these clients may be named or assigned. */ only?: string[] },
): WorkoutSkill {
  const { reads, units, draft } = input;
  const makeId = input.makeId ?? (() => crypto.randomUUID());
  const clients = ctx.only ? ctx.readable.filter((c) => ctx.only!.includes(c.id)) : ctx.readable;
  const said = ` ${normalizeSearchText(ctx.words)} `;
  const coachSaid = (name: string) => {
    const n = normalizeSearchText(name);
    return n !== '' && (said.includes(` ${n}`) || said.includes(` ${n.replace(/s$/, '')}`));
  };

  const ok = (data: unknown, clientIds: string[] = []): SkillResult => ({ content: stripInvisible(JSON.stringify(data)), isError: false, clientIds });
  const fix = (problems: string[], more: Record<string, unknown> = {}): SkillResult => ({ content: stripInvisible(JSON.stringify({ error: 'fix_these', problems, ...more })), isError: true, clientIds: [] });
  const end = (step: WorkoutStep, clientIds: string[] = []): SkillResult => {
    skill.step = step;
    return ok({ result: step.kind === 'draft' ? 'The draft is shown to the coach. Nothing is saved until the coach presses Confirm.' : 'The coach was asked.' }, clientIds);
  };
  const isOff = (c: SovaClient): SkillResult => {
    skill.view = offView(c);
    return { content: JSON.stringify({ error: 'client_off' }), isError: true, clientIds: [] };
  };

  /** The clients behind the ids, or why not. */
  function targets(ids: readonly string[]): SovaClient[] | SkillResult {
    const out: SovaClient[] = [];
    for (const id of ids) {
      const offOne = ctx.off.find((c) => c.id === id);
      if (offOne) return isOff(offOne);
      const c = clients.find((x) => x.id === id);
      if (!c) return fix([`client_ids: ${id} is not one of the coach's clients. Use the id from find_client.`]);
      out.push(c);
    }
    return out;
  }

  /** Words about someone else never reach a client: another client's name only if the coach wrote it. */
  function namesSomeoneElse(doc: WorkoutDoc, before: WorkoutDoc | null, to: readonly SovaClient[]): SkillResult | null {
    const old = new Set(before ? textsOf(before) : []);
    const others = [...ctx.off, ...ctx.readable].filter((c) => !to.some((t) => t.id === c.id));
    for (const text of textsOf(doc).filter((t) => !old.has(t))) {
      const who = offClientNamed(text, others, to);
      if (who && !coachSaid(first(who.name))) return fix(['The name and notes must not mention another client. Write only about the clients this workout is for.']);
    }
    return null;
  }

  async function show(next: SovaDraft, go?: 'day' | 'confirm', newTargets = true): Promise<SkillResult> {
    const ids = next.clients.map((c) => c.id);
    for (const c of newTargets && !ctx.only ? next.clients : []) {
      const twins = sameFirstName(c, ctx.readable, ctx.words);
      if (twins.length === 0) continue;
      return end({ kind: 'which', typed: first(c.name), people: await peopleRows([c, ...twins], reads, ctx.today), draft: next, replaces: c.id }, ids);
    }
    return end({ kind: 'draft', draft: next, ...(go ? { go } : {}) }, ids);
  }

  /** An exercise the coach asked for by name that the library does not have at all. */
  function notInLibrary(names: readonly string[], lib: ExerciseLibrary): string | undefined {
    return names.find((n) => coachSaid(n) && !('row' in lib.find(n)) && lib.search(n, 1).length === 0);
  }

  async function build(raw: unknown): Promise<SkillResult> {
    const args = BuildWorkoutArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error));
    const to = targets(args.data.client_ids);
    if (!Array.isArray(to)) return to;
    const day = args.data.day === undefined ? undefined : resolveDay(args.data.day, ctx.today);
    if (day && !day.ok) return fix([day.problem]);
    const lib = await reads.library();
    const made = draftFromArgs(args.data, lib, units, makeId);
    if (!made.ok) {
      const gone = notInLibrary(made.missing, lib);
      return gone ? end({ kind: 'missing', name: gone }) : fix(made.problems);
    }
    const named = namesSomeoneElse(made.doc, null, to);
    if (named) return named;
    return show({ doc: made.doc, base: made.doc, marks: noMarks(), revised: false, clients: to, ...(day ? { day: day.date } : {}), tainted: false, ids: {} });
  }

  async function edit(raw: unknown): Promise<SkillResult> {
    if (!draft) return fix(['There is no draft yet. Use build_workout.']);
    const now = { current_draft: draftForModel(draft.doc, units) };
    const args = EditWorkoutArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error), now);
    const a = args.data;
    const to = targets(a.client_ids ?? draft.clients.map((c) => c.id));
    if (!Array.isArray(to)) return to;
    const day = a.day === undefined ? undefined : resolveDay(a.day, ctx.today);
    if (day && !day.ok) return fix([day.problem]);
    const next = { ...draft, clients: to, ...(day ? { day: day.date } : {}) };
    if (!a.changes?.length && !a.name && !a.notes) return show(next, a.day !== undefined ? 'confirm' : 'day', !!a.client_ids);
    const lib = await reads.library();
    const made = editDraft(draft.doc, a, lib, units, makeId);
    if (!made.ok) {
      const gone = notInLibrary(made.missing, lib);
      return gone ? end({ kind: 'missing', name: gone }) : fix(made.problems, now);
    }
    const named = namesSomeoneElse(made.doc, draft.doc, to);
    if (named) return named;
    return show({ ...next, doc: made.doc, base: draft.doc, marks: made.marks, revised: true }, undefined, !!a.client_ids);
  }

  const skill: WorkoutSkill = {
    step: null,
    view: null,
    async run(name, raw) {
      if (skill.step || skill.view) return fix(['One card at a time. The coach is looking at one already.']);
      try {
        switch (name) {
          case 'open_workout_builder':
            return { content: openResult(draft, units), isError: false, clientIds: [] };
          case 'find_client': {
            const args = FindClientArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const hits = clientsNamed(args.data.name, clients);
            if (hits.length === 1) return ok({ id: hits[0]!.id, client_name: hits[0]!.name }, [hits[0]!.id]);
            if (hits.length > 1) {
              // The coach may have written the full name where the model passed on only the first.
              const exact = hits.filter((c) => said.includes(` ${normalizeSearchText(c.name)} `));
              if (exact.length === 1) return ok({ id: exact[0]!.id, client_name: exact[0]!.name }, [exact[0]!.id]);
              return end({ kind: 'which', typed: first(args.data.name), people: await peopleRows(hits, reads, ctx.today), draft }, hits.map((c) => c.id));
            }
            const offOne = clientsNamed(args.data.name, ctx.off)[0];
            if (offOne) return isOff(offOne);
            return ctx.only ? fix(['Only the clients already chosen can be used.']) : end({ kind: 'nobody', typed: args.data.name, draft });
          }
          case 'ask_coach': {
            const args = AskCoachArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            return end({ kind: 'ask', question: args.data.question, rows: [args.data.choices, args.data.more_choices].filter((r): r is string[] => !!r) });
          }
          case 'find_exercises': {
            const args = FindExercisesArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const lib = await reads.library();
            const gone = notInLibrary(args.data.names, lib);
            if (gone) return end({ kind: 'missing', name: gone });
            const found = args.data.names.map((n) => {
              const exact = lib.find(n);
              const hits = [...('row' in exact ? [exact.row] : []), ...lib.search(n, 4)].filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i).slice(0, 4);
              return { asked: n, matches: hits.map((r) => ({ name: r.name, equipment: r.equipment, measured_by: trackingTypeLabel(r.trackingType) })) };
            });
            return ok({ exercises: found });
          }
          case 'build_workout':
            return await build(raw);
          case 'edit_workout':
            return await edit(raw);
          default:
            return fix(['unknown tool']);
        }
      } catch {
        return { content: JSON.stringify({ error: 'read_failed' }), isError: true, clientIds: [] };
      }
    },
  };
  return skill;
}

import {
  AskCoachArgs,
  BuildWorkoutArgs,
  EditWorkoutArgs,
  FindClientArgs,
  FindExercisesArgs,
  draftForModel,
  draftFromArgs,
  editDraft,
  lengthHint,
  noMarks,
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
import { askedSkill, coachWords, firstName, fix, offResult, ok, openedTurns, peopleRows, skillPeople, type PersonRow, type SkillContext, type SkillResult, type SovaSkill } from './skill-base';
import { nameForModel, type SovaClient } from './tools';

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
  | { kind: 'which'; typed: string; people: PersonRow[]; draft: SovaDraft | null; replaces?: string }
  | { kind: 'nobody'; typed: string; draft: SovaDraft | null }
  | { kind: 'missing'; name: string };

export type WorkoutInput = { reads: WorkoutReads; units: UnitsLike; draft: SovaDraft | null; makeId?: () => string };

export type WorkoutSkill = SovaSkill<WorkoutStep>;

/** Everything in a workout that a client reads, besides exercise names. */
const textsOf = (doc: WorkoutDoc): string[] =>
  [doc.name, doc.notes, ...doc.blocks.flatMap((b) => b.exercises.flatMap((e) => [e.note, ...e.sets.map((s) => s.note)]))].filter((t): t is string => !!t);

/** Opens the workout tools, holding the draft as it is now. */
export const openerTurns = (before: AssistantTurn[], draft: SovaDraft | null, units: UnitsLike): AssistantTurn[] => openedTurns(before, 'open_workout_builder', openResult(draft, units, sessionHint(before)));
/** From this question; while the coach is answering Sova's own question, from what they typed before it too. */
function sessionHint(before: AssistantTurn[]): string | null {
  const now = before.slice(-1);
  return lengthHint(coachWords(now, 20_000)) ?? (askedSkill(before.slice(0, -1)) ? lengthHint(coachWords(before, 20_000)) : null);
}
const openResult = (draft: SovaDraft | null, units: UnitsLike, hint: string | null = null) =>
  stripInvisible(
    JSON.stringify(draft ? { current_draft: draftForModel(draft.doc, units), for_clients: draft.clients.map((c) => ({ id: c.id, client_name: nameForModel(c.name) })) } : { current_draft: null, note: ['The workout tools are ready.', hint].filter(Boolean).join(' ') }),
  );

export function workoutSkill(input: WorkoutInput, ctx: SkillContext): WorkoutSkill {
  const { reads, units, draft } = input;
  const makeId = input.makeId ?? (() => crypto.randomUUID());
  const people = skillPeople(ctx);
  const { coachSaid } = people;

  const end = (step: WorkoutStep, clientIds: string[] = []): SkillResult => {
    skill.step = step;
    return ok({ result: step.kind === 'draft' ? 'The draft is shown to the coach. Nothing is saved until the coach presses Confirm.' : 'The coach was asked.' }, clientIds);
  };

  /** The clients behind the ids, or why not. */
  function targets(ids: readonly string[]): SovaClient[] | SkillResult {
    const found = people.byId(ids);
    if ('off' in found) return offResult(skill, found.off);
    return 'problem' in found ? fix([found.problem]) : found.clients;
  }

  function namesSomeoneElse(doc: WorkoutDoc, before: WorkoutDoc | null, to: readonly SovaClient[]): SkillResult | null {
    const problem = people.namesSomeoneElse(textsOf(doc), before ? textsOf(before) : [], to, 'workout');
    return problem ? fix([problem]) : null;
  }

  async function show(next: SovaDraft, go?: 'day' | 'confirm', newTargets = true): Promise<SkillResult> {
    const ids = next.clients.map((c) => c.id);
    for (const c of newTargets && !ctx.only ? next.clients : []) {
      const twins = sameFirstName(c, ctx.readable, ctx.words);
      if (twins.length === 0) continue;
      return end({ kind: 'which', typed: firstName(c.name), people: await peopleRows([c, ...twins], reads, ctx.today), draft: next, replaces: c.id }, ids);
    }
    return end({ kind: 'draft', draft: next, ...(go ? { go } : {}) }, ids);
  }

  /** An exercise the coach asked for by name that the library does not have at all. */
  function notInLibrary(names: readonly string[], lib: ExerciseLibrary): string | undefined {
    return names.find((n) => coachSaid(n) && !('row' in lib.find(n)) && lib.search(n, 1).length === 0);
  }

  /** "Bodyweight squat", not in the library: what "squat" finds, so the model need not look again. */
  function closest(name: string, lib: ExerciseLibrary) {
    const parts = name.trim().split(/\s+/);
    for (let from = 1; from < parts.length; from++) {
      const hits = lib.search(parts.slice(from).join(' '), 3);
      if (hits.length) return hits;
    }
    return [];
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
            const hits = people.named(args.data.name);
            if (hits.length === 1) return ok({ id: hits[0]!.id, client_name: nameForModel(hits[0]!.name) }, [hits[0]!.id]);
            if (hits.length > 1) return end({ kind: 'which', typed: firstName(args.data.name), people: await peopleRows(hits, reads, ctx.today), draft }, hits.map((c) => c.id));
            const offOne = people.offNamed(args.data.name);
            if (offOne) return offResult(skill, offOne);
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
              const rows = (rs: typeof hits) => rs.map((r) => ({ name: r.name, equipment: r.equipment, measured_by: trackingTypeLabel(r.trackingType) }));
              return hits.length ? { asked: n, matches: rows(hits) } : { asked: n, matches: [], closest: rows(closest(n, lib)) };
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

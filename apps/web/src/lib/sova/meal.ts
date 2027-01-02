import {
  AskCoachArgs,
  BuildMealPlanArgs,
  EditMealPlanArgs,
  EndMealPlanArgs,
  FindFoodsArgs,
  FindMealsArgs,
  buildMealDraft,
  checkAll,
  draftDish,
  editMealDraft,
  isOpenSwap,
  leaveOuts,
  mealDraftForModel,
  mealSlots,
  mealSwapChoices,
  normalizeSearchText,
  resolveDay,
  savedLeaveOuts,
  searchDishes,
  stripInvisible,
  workoutProblems,
  type AssistantTurn,
  type IsoDate,
  type LeaveOut,
  type MealChangeArgs,
  type MealDraft,
  type MealDraftResult,
  type MealPlace,
  type MealRun,
  type MealSource,
  type SavedFoodNotes,
  type SwapChoice,
} from '@caltracker/shared';
import { clientPicker, fix, offResult, ok, openedTurns, standIn, type NamePick, type PersonRow, type SkillContext, type SkillResult, type SovaSkill } from './skill-base';
import { nameForModel, type SovaClient } from './tools';

export { standIn };

// Sova's meal plan skill in the browser (design spec, section 2 item 20). Like the workout skill: nothing here writes,
// no AI provider is known here, and the first good draft or question ends the coach's question. Two things differ.
// A client's own food notes, lowest calories and current plans are read for the cards and for choosing dishes, and
// never go to the model. And when a name fits two clients, or none, the model goes on with a stand-in: the coach picks
// the person on a card afterwards, so that tap never needs the model again.

/** What the cards need to know about one client. Never sent to the model. */
export type MealClientInfo = { clientId: string; minCalories: number | null; notes: SavedFoodNotes; runs: MealRun[]; /** Changes when any of it does. */ mark: string };

export type MealReads = {
  /** The coach's own recipes. */
  recipes(): Promise<MealSource[]>;
  /** Plain foods for up to 8 names, a few for each. */
  foods(names: readonly string[]): Promise<{ asked: string; source: MealSource }[]>;
  clients(ids: readonly string[]): Promise<MealClientInfo[]>;
  /** For the rows that tell two clients apart. */
  lastTrained(): Promise<Map<string, number>>;
};

export type MealPick = NamePick;

export type SovaMealDraft = {
  plan: MealDraft;
  /** The id it will have in the library. */
  id: string;
  clients: SovaClient[];
  info: MealClientInfo[];
  pending: MealPick[];
  /** Sova changed an earlier draft. */
  revised: boolean;
  start?: IsoDate;
  weeks?: number;
  /** Written after reading a client's messages. */
  tainted: boolean;
  /** The plan as it was when Confirm was last pressed, whether that put it in the library, or no answer came. */
  sent?: string;
  saved?: boolean;
  unsure?: boolean;
  /** What "I've checked this is safe" was ticked for: the plan, the floor and the people. */
  ticked?: string;
};

export type MealThen = { to: 'draft'; draft: SovaMealDraft } | { to: 'end' };
export type MealStep =
  /** `go`: the coach only named a start or a length, so the next card comes straight away. */
  | { kind: 'draft'; draft: SovaMealDraft; go?: boolean }
  /** One meal to swap, with up to three dishes that fit. `without`: what the coach wants out of this one swap. */
  | { kind: 'swap'; draft: SovaMealDraft; place: MealPlace; choices: SwapChoice[]; without: string[] }
  | { kind: 'ask'; question: string; rows: string[][] }
  | { kind: 'which'; typed: string; people: PersonRow[]; then: MealThen }
  | { kind: 'nobody'; typed: string; then: MealThen }
  | { kind: 'end'; client: SovaClient; runs: MealRun[] }
  | { kind: 'norecipes' };

export type MealInput = { reads: MealReads; draft: SovaMealDraft | null; makeId?: () => string };
export type MealSkill = SovaSkill<MealStep>;

/** What these clients' own food notes leave out. */
export const savedOuts = (info: readonly MealClientInfo[]): LeaveOut[] => [...new Map(info.flatMap((i) => savedLeaveOuts(i.notes)).map((l) => [l.label, l])).values()];

/** Up to three other dishes for one place, leaving out everything the plan, the clients' notes and this swap leave out. */
export const swapStep = (draft: SovaMealDraft, place: MealPlace, library: readonly MealSource[], without: string[] = []): MealStep => ({
  kind: 'swap',
  draft,
  place,
  without,
  choices: mealSwapChoices(draft.plan, place, library, [...savedOuts(draft.info), ...leaveOuts(without)]),
});

/** The card for the next name that needs a person, if any. */
export function pickStep(pick: MealPick, then: MealThen): MealStep {
  return pick.people.length > 0 ? { kind: 'which', ...pick, then } : { kind: 'nobody', typed: pick.typed, then };
}
export const draftStep = (draft: SovaMealDraft, go = false): MealStep => (draft.pending[0] ? pickStep(draft.pending[0], { to: 'draft', draft }) : { kind: 'draft', draft, ...(go ? { go } : {}) });

const openResult = (d: SovaMealDraft | null) =>
  stripInvisible(
    JSON.stringify(
      d
        ? { current_draft: mealDraftForModel(d.plan), for_clients: [...d.clients.map((c) => ({ id: c.id, client_name: nameForModel(c.name) })), ...d.pending.map((p) => ({ id: standIn(p.typed), client_name: p.typed }))] }
        : { current_draft: null, note: 'The meal plan tools are ready.' },
    ),
  );
/** Opens the meal plan tools, holding the draft as it is now. */
export const mealOpenerTurns = (before: AssistantTurn[], draft: SovaMealDraft | null): AssistantTurn[] => openedTurns(before, 'open_meal_planner', openResult(draft));

const MEALS_SENT = 12;

export function mealSkill(input: MealInput, ctx: SkillContext): MealSkill {
  const { reads, draft } = input;
  const makeId = input.makeId ?? (() => crypto.randomUUID());
  const picker = clientPicker(ctx, reads, (c) => offResult(skill, c), draft?.pending);
  const { people, targets } = picker;

  const end = (step: MealStep, clientIds: string[] = []): SkillResult => {
    skill.step = step;
    return ok({ result: step.kind === 'draft' ? 'The draft is shown to the coach. Nothing is saved until the coach presses Confirm.' : 'The coach was asked.' }, clientIds);
  };

  /**
   * Why there is no plan, from `open`: the same try without the client's food notes. When that one works, only the notes
   * are in the way: the coach is told, the model is not, as its answer would say what the notes leave out.
   */
  const noPlan = (open: MealDraftResult, more: Record<string, unknown> = {}): SkillResult => (open.ok ? end({ kind: 'norecipes' }) : fix(open.problems, more));

  /** Recipes, the draft's own dishes, and foods for the names that are neither. */
  async function dishes(names: readonly string[]): Promise<MealSource[]> {
    const known = [...(await reads.recipes()), ...(draft?.plan.items.map((i) => i.source) ?? [])];
    const have = new Set(known.map((s) => normalizeSearchText(s.name)));
    const missing = [...new Set(names.filter((n) => !have.has(normalizeSearchText(n))))].slice(0, 8);
    return [...known, ...(missing.length ? (await reads.foods(missing)).map((f) => f.source) : [])];
  }

  const when = (a: { start?: string | undefined; runs_weeks?: number | undefined }): { start?: IsoDate; weeks?: number } | SkillResult => {
    const day = a.start === undefined ? null : resolveDay(a.start, ctx.today);
    if (day && !day.ok) return fix([day.problem]);
    return { ...(day?.date ? { start: day.date } : {}), ...(a.runs_weeks ? { weeks: a.runs_weeks } : {}) };
  };

  const show = (next: SovaMealDraft, go = false): SkillResult => end(draftStep(next, go), [...next.clients.map((c) => c.id), ...next.pending.flatMap((p) => p.people.map((r) => r.client.id))]);

  async function build(raw: unknown): Promise<SkillResult> {
    const args = BuildMealPlanArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error));
    const a = args.data;
    const to = await targets(a.client_ids);
    if ('content' in to) return to;
    const at = when(a);
    if ('content' in at) return at;
    const [info, all] = await Promise.all([reads.clients(to.clients.map((c) => c.id)), dishes((a.dishes ?? []).map((d) => d.name))]);
    const made = buildMealDraft(a, all, savedOuts(info));
    if (!made.ok) return 'noRecipes' in made && !a.dishes?.length ? end({ kind: 'norecipes' }) : noPlan(buildMealDraft(a, all));
    const named = people.namesSomeoneElse([a.name, a.note ?? ''], [], to.clients, 'meal plan');
    if (named) return fix([named]);
    return show({ plan: made.draft, id: makeId(), ...to, info, revised: false, ...at, tainted: false });
  }

  async function edit(raw: unknown): Promise<SkillResult> {
    if (!draft) return fix(['There is no draft yet. Use build_meal_plan.']);
    const now = { current_draft: mealDraftForModel(draft.plan) };
    const args = EditMealPlanArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error), now);
    const { client_ids, start, runs_weeks, ...change } = args.data;
    const to = client_ids ? await targets(client_ids, draft.clients.map((c) => c.id)) : { clients: draft.clients, pending: draft.pending };
    if ('content' in to) return to;
    const at = when({ start, runs_weeks });
    if ('content' in at) return at;
    const info = await reads.clients(to.clients.map((c) => c.id));
    let next: SovaMealDraft = { ...draft, ...to, info, ...at };
    // A swap with no dish named: the coach picks from three on a card.
    const swap = (change.changes ?? []).find(isOpenSwap);
    if (swap) {
      if ((change.changes ?? []).filter(isOpenSwap).length > 1) return fix(['one meal at a time: the coach picks the new dish on a card'], now);
      change.changes = change.changes!.filter((c: MealChangeArgs) => c !== swap);
    }
    const nothing = !Object.values(change).some((v) => v !== undefined && (!Array.isArray(v) || v.length > 0));
    const pickDish = async (d: SovaMealDraft): Promise<SkillResult> => {
      const place = { week: swap!.week ?? 1, day: swap!.day, slot: swap!.meal };
      if (place.week > d.plan.cycleWeeks || !mealSlots(d.plan.mealsPerDay).includes(place.slot)) return fix(['that meal is not in the draft'], now);
      return end(swapStep(d, place, await reads.recipes(), swap!.without ? [swap!.without] : []), d.clients.map((c) => c.id));
    };
    if (nothing && swap) return await pickDish(next);
    if (nothing) return show(next, start !== undefined || runs_weeks !== undefined);
    // The model does not see the dishes, so a name is the coach's own words for one of them.
    for (const c of change.changes ?? []) {
      if (!c.replace) continue;
      const there = draft.plan.items.filter((i) => (!c.meal || i.slot === c.meal) && (c.week === undefined || i.week === c.week) && (c.day === undefined || i.day === c.day));
      const dish = draftDish(c.replace, there);
      if (!dish) return end({ kind: 'ask', question: `I’m not sure which dish you mean by “${c.replace}”. Which one on the card should I change?`, rows: [] });
      c.replace = dish;
    }
    const all = await dishes((change.changes ?? []).flatMap((c) => (c.name ? [c.name] : [])));
    const made = editMealDraft(draft.plan, change, all, savedOuts(info));
    if (!made.ok) return noPlan(editMealDraft(draft.plan, change, all), now);
    const named = people.namesSomeoneElse([made.draft.name, made.draft.note], [draft.plan.name, draft.plan.note], to.clients, 'meal plan');
    if (named) return fix([named]);
    next = { ...next, plan: made.draft, revised: true };
    return swap ? await pickDish(next) : show(next);
  }

  const skill: MealSkill = {
    step: null,
    view: null,
    async run(name, raw) {
      if (skill.step || skill.view) return fix(['One card at a time. The coach is looking at one already.']);
      try {
        switch (name) {
          case 'open_meal_planner':
            return { content: openResult(draft), isError: false, clientIds: [] };
          case 'find_client':
            return await picker.find(raw);
          case 'ask_coach': {
            const args = AskCoachArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            return end({ kind: 'ask', question: args.data.question, rows: [args.data.choices, args.data.more_choices].filter((r): r is string[] => !!r) });
          }
          case 'find_meals': {
            const args = FindMealsArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const { meal, search, leave_out } = args.data;
            const outs = leaveOuts([...(draft?.plan.leaveOut ?? []), ...(leave_out ?? [])]);
            const fit = (await reads.recipes()).filter((r) => (!meal || r.slots.length === 0 || r.slots.includes(meal)) && checkAll(r, outs).state === 'clear');
            const hits = search ? searchDishes(search, fit, MEALS_SENT) : fit.slice(0, MEALS_SENT);
            return ok({ recipes: hits.map((r) => ({ name: r.name, ...(r.slots.length ? { meals: r.slots.join(', ').toLowerCase() } : {}), kcal: Math.round(r.kcal) })), ...(hits.length ? {} : { note: 'None of the coach’s recipes fit. Try find_foods.' }) });
          }
          case 'find_foods': {
            const args = FindFoodsArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const found = await reads.foods(args.data.names);
            return ok({ foods: args.data.names.map((asked) => ({ asked, matches: found.filter((f) => f.asked === asked).map((f) => ({ name: f.source.name, serving: f.source.serving, kcal: Math.round(f.source.kcal) })) })) });
          }
          case 'build_meal_plan':
            return await build(raw);
          case 'edit_meal_plan':
            return await edit(raw);
          case 'end_meal_plan': {
            const args = EndMealPlanArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const to = await targets([args.data.client_id]);
            if ('content' in to) return to;
            if (to.pending[0]) return end(pickStep(to.pending[0], { to: 'end' }), to.pending[0].people.map((p) => p.client.id));
            const client = to.clients[0]!;
            return end({ kind: 'end', client, runs: (await reads.clients([client.id]))[0]?.runs ?? [] }, [client.id]);
          }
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

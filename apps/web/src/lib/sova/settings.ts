import {
  AskCoachArgs,
  CannotChangeArgs,
  clientsNamed,
  numberSaid,
  resolveDay,
  SetCaloriesArgs,
  SetClientSwapsArgs,
  SetMyUnitsArgs,
  SetTemporaryGoalArgs,
  settingsCard,
  settingsChanged,
  settingsDates,
  settingsWeekStart,
  SetWeekPlanArgs,
  stripInvisible,
  swapAllCard,
  swapCard,
  SwapsOnForAllArgs,
  unitsCard,
  unitWord,
  workoutProblems,
  addDays,
  type AssistantTurn,
  type CannotChange,
  type IsoDate,
  type SettingsAsk,
  type SettingsCard,
  type SettingsFacts,
  type SettingsStop,
  type SwapAllFacts,
  type SwitchAsk,
  type SwitchCard,
  type UnitsAsk,
  type UnitsFacts,
} from '@caltracker/shared';
import { clientPicker, firstName, fix, offResult, ok, openedTurns, type PersonRow, type SkillContext, type SkillResult, type SovaSkill } from './skill-base';
import { nameForModel, type SovaClient } from './tools';

// Sova's settings skill in the browser (design spec, section 2 item 20): a client's daily calories, a temporary goal and
// a week plan, who may swap workouts, the coach's own units, and the things Sova never changes. Like the other skills nothing here writes, and the first card or
// question ends the coach's question. Calories are only ever the coach's own typed number. What the client has now
// (target, lowest calories, plans), who has swaps on and the coach's units are read for the card and never go to the model.

/** What the coach asked for. A week plan with no day given starts on the client's next Monday, known once they are read. */
export type NutritionWish = Exclude<SettingsAsk, { kind: 'week' }> | { kind: 'week'; highDays: number[]; extra: number; start: IsoDate | null };
export type SettingsWish = NutritionWish | SwitchAsk;
export const isSwitch = (ask: SettingsWish): ask is SwitchAsk => ask.kind === 'swap' || ask.kind === 'swap_all' || ask.kind === 'units';

export type SettingsReads = {
  facts(clientId: string): Promise<SettingsFacts>;
  /** For the rows that tell two clients apart. */
  lastTrained(): Promise<Map<string, number>>;
  /** May this client swap workouts now. */
  swaps(clientId: string): Promise<boolean>;
  swapAll(): Promise<SwapAllFacts>;
  /** The coach's own. */
  units(): Promise<UnitsFacts>;
};

export type SettingsStep =
  /** `lead`: said above the card, or null for a card that opens with its warning. */
  | { kind: 'card'; client: SovaClient; card: SettingsCard; lead: string | null }
  /** Workout swaps or the coach's own units. `client`: null for everyone, and for units. */
  | { kind: 'switch'; client: SovaClient | null; card: SwitchCard }
  /** Which unit, or the coach's own instead of a client's: a tap draws the card. */
  | { kind: 'pick'; say: string; chips: { label: string; ask: UnitsAsk }[] }
  /** Why there is no card. Said to the coach only: it can hold the client's numbers. */
  | { kind: 'stop'; client: SovaClient; ask: NutritionWish; why: SettingsStop['why']; say: string; today: IsoDate }
  /** Something Sova never changes, and the page where the coach can. Or nothing to change. */
  | { kind: 'no'; say: string; row: { title: string; sub: string; href: string } | null }
  | { kind: 'ask'; question: string; rows: string[][] }
  | { kind: 'which'; typed: string; people: PersonRow[]; ask: SettingsWish }
  | { kind: 'nobody'; typed: string; ask: SettingsWish };

/** `card`: the change on screen, so "make it 2,300" has something to change. No client yet while the coach picks one. */
export type SettingsInput = { reads: SettingsReads; card: { client: SovaClient | null; ask: SettingsWish } | null };
export type SettingsSkill = SovaSkill<SettingsStep>;

/** A week plan may start this far ahead. */
const WEEKS_AHEAD = 8;

/**
 * The card for one client and one change, from what the client has now. Also used after a tap: picking the client, other
 * dates, "Show it again", and when something changed before Confirm (`before` is that card).
 */
export async function readSettings(reads: SettingsReads, client: SovaClient | null, ask: SettingsWish, before?: SettingsCard): Promise<SettingsStep> {
  if (isSwitch(ask)) return readSwitch(reads, client, ask);
  if (!client) throw new Error('no client');
  const facts = await reads.facts(client.id);
  const full: SettingsAsk = ask.kind === 'week' ? { ...ask, start: ask.start ?? settingsWeekStart(facts.today) } : ask;
  const out = settingsCard(full, facts, client.name);
  if (!out.ok) return { kind: 'stop', client, ask, why: out.why, say: out.say, today: facts.today };
  return { kind: 'card', client, card: out.card, lead: before ? settingsChanged(client.name, before.calories, out.card.calories) : out.card.lead };
}

/** The same for workout swaps and the coach's own units. */
export async function readSwitch(reads: SettingsReads, client: SovaClient | null, ask: SwitchAsk, before?: SwitchCard): Promise<SettingsStep> {
  let out: SwitchCard | string;
  if (ask.kind === 'units') {
    if (!ask.weight && !ask.distance) return WHICH_UNIT;
    out = unitsCard(ask, await reads.units(), !!before);
  } else if (ask.kind === 'swap_all') {
    out = swapAllCard(await reads.swapAll(), before);
  } else {
    if (!client) throw new Error('no client');
    out = swapCard(client.name, ask.on, await reads.swaps(client.id));
  }
  return typeof out === 'string' ? { kind: 'no', say: out, row: null } : { kind: 'switch', client: ask.kind === 'swap' ? client : null, card: out };
}

const WHICH_UNIT: SettingsStep = {
  kind: 'pick',
  say: 'Weight or distance?',
  chips: [
    { label: 'Weight in kg', ask: { kind: 'units', weight: 'kg' } },
    { label: 'Weight in lb', ask: { kind: 'units', weight: 'lb' } },
    { label: 'Distance in km', ask: { kind: 'units', distance: 'km' } },
    { label: 'Distance in miles', ask: { kind: 'units', distance: 'mi' } },
  ],
};

const ROWS: Record<Exclude<CannotChange, 'client_sign_in' | 'client_units'>, Extract<SettingsStep, { kind: 'no' }>> = {
  my_sign_in: { kind: 'no', say: 'You do that one yourself, so your account stays yours.', row: { title: 'Security settings', sub: 'Password, passkeys, authenticator', href: '/profile' } },
  my_subscription: { kind: 'no', say: 'Billing is also yours to change.', row: { title: 'Subscription', sub: 'Plan, renewal, cancel', href: '/subscription' } },
};

const NOT_YET = 'Not confirmed yet. To change it, call the tool again with everything it needs.';
const switchChange = (ask: SwitchAsk) =>
  ask.kind === 'swap' ? { tool: 'set_client_swaps', swaps: ask.on ? 'on' : 'off' } : ask.kind === 'swap_all' ? { tool: 'swaps_on_for_all' } : { tool: 'set_my_units', ...(ask.weight ? { weight: ask.weight } : {}), ...(ask.distance ? { distance: unitWord(ask.distance) } : {}) };
/** The change on screen, in the coach's own numbers only. */
const openResult = (card: SettingsInput['card']) => {
  if (!card) return JSON.stringify({ current_change: null, note: 'The settings tools are ready.' });
  const { ask, client } = card;
  if (isSwitch(ask)) return stripInvisible(JSON.stringify({ current_change: { ...switchChange(ask), ...(client ? { client_id: client.id, client_name: nameForModel(client.name) } : {}) }, note: NOT_YET }));
  const change = ask.kind === 'week' ? { tool: 'set_week_plan', higher_days: ask.highDays.map((d) => WEEKDAYS[d - 1]), start: ask.start } : ask.kind === 'temporary' ? { tool: 'set_temporary_goal', calories: ask.calories, start: ask.start, end: ask.end } : { tool: 'set_daily_calories', calories: ask.calories };
  return stripInvisible(JSON.stringify({ current_change: { ...change, ...(client ? { client_id: client.id, client_name: nameForModel(client.name) } : {}) }, note: NOT_YET }));
};
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
/** Opens the settings tools, holding the change on screen. */
export const settingsOpenerTurns = (before: AssistantTurn[], card: SettingsInput['card']): AssistantTurn[] => openedTurns(before, 'open_settings', openResult(card));

export function settingsSkill(input: SettingsInput, ctx: SkillContext): SettingsSkill {
  const { reads } = input;
  const picker = clientPicker(ctx, reads, (c) => offResult(skill, c));
  const end = (step: SettingsStep, clientIds: string[] = []): SkillResult => {
    skill.step = step;
    return ok({ result: step.kind === 'card' || step.kind === 'switch' ? 'A card is shown to the coach. Nothing changes until the coach presses Confirm.' : 'The coach was told or asked.' }, clientIds);
  };
  const notSaid = (n: number) => (numberSaid(n, ctx.words) ? null : fix([`the coach did not type ${n}. Use only a number the coach typed, or call ask_coach for it.`]));

  async function show(clientId: string, ask: SettingsWish): Promise<SkillResult> {
    const settled = input.card?.client?.id === clientId ? [clientId] : [];
    const to = await picker.targets([clientId], settled);
    if ('content' in to) return to;
    const pick = to.pending[0];
    if (pick) return end(pick.people.length ? { kind: 'which', ...pick, ask } : { kind: 'nobody', typed: pick.typed, ask }, pick.people.map((p) => p.client.id));
    return end(await readSettings(reads, to.clients[0]!, ask), [clientId]);
  }

  async function calories(raw: unknown): Promise<SkillResult> {
    const args = SetCaloriesArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error));
    return notSaid(args.data.calories) ?? (await show(args.data.client_id, { kind: 'calories', calories: args.data.calories }));
  }
  async function temporary(raw: unknown): Promise<SkillResult> {
    const args = SetTemporaryGoalArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error));
    const a = args.data;
    const dates = settingsDates(a.start, a.end, ctx.today);
    if (!dates.ok) return fix([dates.problem]);
    return notSaid(a.calories) ?? (await show(a.client_id, { kind: 'temporary', calories: a.calories, start: dates.start, end: dates.end }));
  }
  async function week(raw: unknown): Promise<SkillResult> {
    const args = SetWeekPlanArgs.safeParse(raw);
    if (!args.success) return fix(workoutProblems(args.error));
    const a = args.data;
    let start: IsoDate | null = null;
    if (a.start) {
      // A passed day is fine here: the card says so.
      const day = resolveDay(a.start, a.start < ctx.today ? a.start : ctx.today);
      if (!day.ok) return fix([day.problem]);
      start = day.date! < ctx.today ? day.date! : settingsWeekStart(day.date!);
      if (start > addDays(ctx.today, WEEKS_AHEAD * 7)) return fix([`start must be within ${WEEKS_AHEAD} weeks`]);
    }
    // Only a number the model passed on has to be the coach's; without one the app's own is used.
    const given = typeof raw === 'object' && raw !== null && (raw as { extra_calories?: unknown }).extra_calories;
    const wrong = given !== undefined && given !== null && given !== '' && given !== false ? notSaid(a.extra_calories) : null;
    return wrong ?? (await show(a.client_id, { kind: 'week', highDays: a.higher_days, extra: a.extra_calories, start }));
  }

  const skill: SettingsSkill = {
    step: null,
    view: null,
    async run(name, raw) {
      if (skill.step || skill.view) return fix(['One card at a time. The coach is looking at one already.']);
      try {
        switch (name) {
          case 'open_settings':
            return { content: openResult(input.card), isError: false, clientIds: [] };
          case 'find_client':
            return await picker.find(raw);
          case 'ask_coach': {
            const args = AskCoachArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            // Sova never suggests calories: a question with a number the coach did not type is not shown.
            const said = [args.data.question, ...(args.data.choices ?? []), ...(args.data.more_choices ?? [])].join(' ').replace(/\d{4}-\d{2}-\d{2}/g, '');
            const made = [...said.matchAll(/\d[\d,]*/g)].map((m) => Number(m[0].replace(/,/g, ''))).find((n) => n >= 500 && !numberSaid(n, ctx.words));
            if (made !== undefined) return fix([`never suggest calories: the coach did not type ${made}. Ask without it.`]);
            return end({ kind: 'ask', question: args.data.question, rows: [args.data.choices, args.data.more_choices].filter((r): r is string[] => !!r) });
          }
          case 'set_daily_calories':
            return await calories(raw);
          case 'set_temporary_goal':
            return await temporary(raw);
          case 'set_week_plan':
            return await week(raw);
          case 'set_client_swaps': {
            const args = SetClientSwapsArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            return await show(args.data.client_id, { kind: 'swap', on: args.data.swaps === 'on' });
          }
          case 'swaps_on_for_all': {
            const args = SwapsOnForAllArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            return end(await readSwitch(reads, null, { kind: 'swap_all' }));
          }
          case 'set_my_units': {
            const args = SetMyUnitsArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const { weight, distance } = args.data;
            return end(await readSwitch(reads, null, { kind: 'units', ...(weight ? { weight } : {}), ...(distance ? { distance } : {}) }));
          }
          case 'cannot_change': {
            const args = CannotChangeArgs.safeParse(raw);
            if (!args.success) return fix(workoutProblems(args.error));
            const { about, client_name, unit } = args.data;
            if (about === 'client_units') {
              const mine: UnitsAsk | null = unit === 'kg' || unit === 'lb' ? { kind: 'units', weight: unit } : unit ? { kind: 'units', distance: unit } : null;
              return end({ kind: 'pick', say: 'I can only change your own units, not a client’s.', chips: unit && mine ? [{ label: `Show my units in ${unitWord(unit)}`, ask: mine }] : [] });
            }
            if (about !== 'client_sign_in') return end(ROWS[about]);
            const who = client_name ? clientsNamed(client_name, picker.people.clients) : [];
            const names = new Set(who.map((c) => firstName(c.name)));
            return end({ kind: 'no', say: `Only ${names.size === 1 ? [...names][0]! : 'the client'} can change their sign-in details.`, row: null });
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

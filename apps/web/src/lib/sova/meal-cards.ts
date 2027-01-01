import {
  addDays,
  draftDayName,
  dropFlagged,
  leaveOuts,
  lowCalories,
  mealDate,
  mealFlags,
  mealPlanEffect,
  mealPlanEnd,
  mealPlanPayload,
  mealSwapChoice,
  normalizeSearchText,
  runningPlan,
  swapMeal,
  type IsoDate,
  type LowCalories,
  type MealDraft,
  type MealFlag,
  type MealPlanSlot,
  type MealRun,
  type MealSource,
} from '@caltracker/shared';
import { draftStep, pickStep, savedOuts, type MealClientInfo, type MealReads, type MealStep, type MealThen, type SovaMealDraft } from './meal';
import type { PersonRow } from './skill-base';
import type { SovaClient } from './tools';
import { whoWords } from './workout-cards';

// The steps of the meal plan card in the chat (drawing meal-v2), as plain data. Every tap, picking a person included,
// is handled here or in the card itself: none of them asks the model, so the daily question limit never stops a coach
// half way.

/** Nothing fits well enough for these meals; `only` is the one dish that does. */
export type ShortMeal = { slot: MealPlanSlot; only: MealSource | null };

export type MealCard =
  | Exclude<MealStep, { kind: 'draft' }>
  /** `at`: the week and day it opens on. */
  | { kind: 'draft'; draft: SovaMealDraft; lead: string; at?: { week: number; day: number } }
  | { kind: 'clients'; people: PersonRow[]; then: MealThen }
  | { kind: 'check'; draft: SovaMealDraft; flags: MealFlag[] }
  /** Leaving dishes out left too little for these meals. `draft` still has them. */
  | { kind: 'short'; draft: SovaMealDraft; short: ShortMeal[] }
  | { kind: 'start'; draft: SovaMealDraft }
  | { kind: 'low'; draft: SovaMealDraft; low: LowCalories }
  | { kind: 'confirm'; draft: SovaMealDraft; start: IsoDate; weeks: number; low: LowCalories | null; notice: string }
  | { kind: 'done'; draft: SovaMealDraft; start: IsoDate; weeks: number }
  | { kind: 'more'; draft: SovaMealDraft; people: SovaClient[] }
  /** Null: ending a plan was cancelled. */
  | { kind: 'cancelled'; draft: SovaMealDraft | null }
  | { kind: 'ended'; client: SovaClient; run: MealRun }
  | { kind: 'leave'; draft: SovaMealDraft; via: 'close' | 'new' };

export const FIRST_MEAL_LEAD = 'Tap a meal to change it.';
export const DEFAULT_WEEKS = 4;

const first = (name: string) => name.split(' ')[0] || name;
const list = (xs: readonly string[]) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)!}`);
export const kcalWords = (n: number): string => n.toLocaleString('en-US');

const print = (d: SovaMealDraft) => JSON.stringify(d.plan);
const changedSinceSent = (d: SovaMealDraft) => d.sent !== undefined && d.sent !== print(d);
/** In the library exactly as it is now. */
export const isSavedPlan = (d: SovaMealDraft): boolean => d.saved === true && !changedSinceSent(d);

// ---------------------------------------------------------------------------------------------------------------------
// What is left out

/** Everything left out: what the coach said, then what the clients' own food notes add. */
export const outLabels = (d: SovaMealDraft): string[] => [...new Set([...leaveOuts(d.plan.leaveOut), ...savedOuts(d.info)].map((l) => l.label))];
export const draftFlags = (d: SovaMealDraft): MealFlag[] => mealFlags(d.plan, savedOuts(d.info));
/** "Leaves out: peanuts · checked in every ingredient list", or how many dishes still need a look. */
export function leaveWords(d: SovaMealDraft): string | null {
  const labels = outLabels(d);
  if (labels.length === 0) return null;
  const n = draftFlags(d).length;
  return `Leaves out: ${labels.join(', ')} · ${n === 0 ? 'checked in every ingredient list' : `${n} ${n === 1 ? 'dish' : 'dishes'} to check`}`;
}
export function checkLead(flags: readonly MealFlag[]): string {
  const unknown = flags.filter((f) => f.check.state === 'unknown');
  const sure = flags.length - unknown.length;
  const what = (fs: readonly MealFlag[]) => list([...new Set(fs.map((f) => f.check.label))]);
  const cant = unknown.length ? `I can’t check ${unknown.length === 1 && sure === 0 ? 'this' : 'these'} for ${what(unknown)}: ${unknown.every((f) => f.source.ingredients === null) ? 'no ingredient list' : 'not every ingredient is known'}.` : '';
  if (sure === 0) return cant;
  const has = `${sure === 1 ? 'One dish has' : `${sure} dishes have`} ${what(flags.filter((f) => f.check.state === 'has'))}, which this plan leaves out.`;
  return cant ? `${has} And ${cant}` : has;
}
export const flagWords = (f: MealFlag): string =>
  `${f.source.kind === 'recipe' ? 'Your recipe' : 'Food database'} · ${f.check.state === 'has' ? `has ${f.check.found}` : f.source.ingredients === null ? 'ingredients missing' : 'a packaged ingredient isn’t listed in full'}`;

/** "Leave them out": a new draft, or the meals for which too little fits. */
export function leaveThemOut(d: SovaMealDraft, library: readonly MealSource[]): MealCard {
  const flags = draftFlags(d);
  const { draft, short } = dropFlagged(d.plan, library, savedOuts(d.info));
  const next: SovaMealDraft = { ...d, plan: draft, revised: true };
  if (short.length > 0) return { kind: 'short', draft: d, short };
  return { kind: 'draft', draft: next, lead: `Done. Left out ${list(flags.map((f) => f.source.name))}.` };
}
/** One dish in every place of a meal that is still flagged. */
export function useEverywhere(d: SovaMealDraft, slot: MealPlanSlot, source: MealSource): SovaMealDraft {
  const bad = new Set(draftFlags(d).map((f) => `${f.source.kind}${f.source.id}`));
  const plan = d.plan.items.filter((i) => i.slot === slot && bad.has(`${i.source.kind}${i.source.id}`)).reduce<MealDraft>((p, i) => swapMeal(p, i, mealSwapChoice(p, i, source)), d.plan);
  return { ...d, plan, revised: true };
}

/** The coach's pick for a meal where too little fits; then whatever is still flagged. */
export function useInstead(d: SovaMealDraft, slot: MealPlanSlot, source: MealSource, library: readonly MealSource[]): MealCard {
  const next = useEverywhere(d, slot, source);
  return draftFlags(next).length > 0 ? leaveThemOut(next, library) : { kind: 'draft', draft: next, lead: `Done. ${source.name} is in.` };
}

// ---------------------------------------------------------------------------------------------------------------------
// From one card to the next

const lowOf = (d: SovaMealDraft) => lowCalories(d.plan, d.clients.map((c) => ({ id: c.id, minCalories: d.info.find((i) => i.clientId === c.id)?.minCalories ?? null })));
const tickKey = (d: SovaMealDraft, low: LowCalories) => JSON.stringify([print(d), low.floor, d.clients.map((c) => c.id).sort()]);
/** The coach ticked "I've checked this is safe" for exactly this plan, floor and people. */
export const ticked = (d: SovaMealDraft, low: LowCalories): SovaMealDraft => ({ ...d, ticked: tickKey(d, low) });

/** What the coach must see next on the way to Confirm. `from` start: the start and length were just chosen. */
export function nextCard(d: SovaMealDraft, today: IsoDate, from: 'draft' | 'start', makeId: () => string, notice = ''): MealCard {
  if (d.pending[0]) return pickStep(d.pending[0], { to: 'draft', draft: d }) as MealCard;
  if (d.clients.length === 0) return { kind: 'nobody', typed: '', then: { to: 'draft', draft: d } };
  const flags = draftFlags(d);
  if (flags.length > 0) return { kind: 'check', draft: d, flags };
  if (from === 'draft' || !d.start || !d.weeks || d.start < today) return { kind: 'start', draft: d };
  const low = lowOf(d);
  if (low && d.ticked !== tickKey(d, low)) return { kind: 'low', draft: d, low };
  // A plan changed after it was sent is a new plan: the one in the library is never touched.
  const draft = { ...d };
  if (changedSinceSent(d)) {
    draft.id = makeId();
    delete draft.sent;
    delete draft.saved;
    delete draft.unsure;
  }
  return { kind: 'confirm', draft, start: d.start, weeks: d.weeks, low, notice };
}

/** The card an answer of the skill opens with. */
export function mealCardFor(step: MealStep, today: IsoDate, makeId: () => string = () => crypto.randomUUID()): MealCard {
  if (step.kind !== 'draft') return step;
  const { draft, go } = step;
  if (go) return nextCard(draft, today, draft.start && draft.weeks ? 'start' : 'draft', makeId);
  return { kind: 'draft', draft, lead: draft.revised ? 'Done.' : FIRST_MEAL_LEAD };
}
/** Assign on the draft: recipes and clients are read again first, so the card never shows old numbers or old plans. */
export async function assignFrom(d: SovaMealDraft, reads: MealReads, today: IsoDate, makeId: () => string, from: 'draft' | 'start' = 'draft', notice = ''): Promise<MealCard> {
  return nextCard(await refreshed(d, reads), today, from, makeId, notice);
}
export async function refreshed(d: SovaMealDraft, reads: MealReads): Promise<SovaMealDraft> {
  const [info, recipes] = await Promise.all([reads.clients(d.clients.map((c) => c.id)), reads.recipes()]);
  const now = new Map(recipes.map((r) => [r.id, r]));
  const fresh = (s: MealSource) => (s.kind === 'recipe' ? (now.get(s.id) ?? s) : s);
  // A plan already sent stays as it was sent.
  const plan = d.sent !== undefined || d.plan.items.every((i) => JSON.stringify(fresh(i.source)) === JSON.stringify(i.source)) ? d.plan : { ...d.plan, items: d.plan.items.map((i) => ({ ...i, source: fresh(i.source) })) };
  return { ...d, info, plan };
}

/** A person picked from a list: the model is not asked. */
export async function picked(client: SovaClient, then: MealThen, reads: MealReads, today: IsoDate): Promise<MealCard> {
  const info = await reads.clients([client.id]);
  if (then.to === 'end') return { kind: 'end', client, runs: info[0]?.runs ?? [] };
  const { draft } = then;
  const had = draft.clients.some((c) => c.id === client.id);
  return mealCardFor(
    draftStep({ ...draft, clients: had ? draft.clients : [...draft.clients, client], info: [...draft.info.filter((i) => i.clientId !== client.id), ...info], pending: draft.pending.slice(1) }),
    today,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Confirm

/** What the Confirm button sends (meal-confirm.ts). */
export type MealAssign = { plan: Record<string, unknown>; clients: { clientId: string; mark: string }[]; start: IsoDate; weeks: number };
export type MealOutcome =
  | { kind: 'assigned' }
  /** These clients switched Sova off: nothing was written. */
  | { kind: 'off'; clientIds: string[] }
  /** Their plans, notes or lowest calories changed since the card was made: nothing was written. */
  | { kind: 'changed'; clientIds: string[] }
  | { kind: 'failed'; why?: 'past_day' }
  /** No answer: it may or may not have gone through. */
  | { kind: 'unknown' };

export const mealAssign = (d: SovaMealDraft, workspaceId: string, start: IsoDate, weeks: number): MealAssign => ({
  plan: mealPlanPayload(d.plan, workspaceId, d.id),
  clients: d.clients.flatMap((c) => d.info.filter((i) => i.clientId === c.id).map((i) => ({ clientId: c.id, mark: i.mark }))),
  start,
  weeks,
});

export function afterAssign(d: SovaMealDraft, outcome: MealOutcome): SovaMealDraft {
  const sent = { ...d, sent: print(d) };
  if (outcome.kind === 'unknown') return { ...sent, unsure: true };
  if (outcome.kind === 'off') return { ...sent, clients: d.clients.filter((c) => !outcome.clientIds.includes(c.id)), info: d.info.filter((i) => !outcome.clientIds.includes(i.clientId)) };
  return outcome.kind === 'assigned' ? { ...sent, saved: true, unsure: false } : sent;
}

/** What one client's plans look like before and after, in words (assign_meal_plan ends every plan that overlaps). */
export function changeWords(client: SovaClient, info: MealClientInfo | undefined, start: IsoDate, weeks: number, today: IsoDate): { now: { title: string; sub: string }; warn: string | null; after: string } {
  const runs = info?.runs ?? [];
  const end = mealPlanEnd(start, weeks);
  const { replaces, neverStarts, next } = mealPlanEffect(runs, start, end);
  const over = replaces ?? neverStarts.find((r) => r.startsOn <= today) ?? null;
  const never = neverStarts.filter((r) => r !== over);
  const on = runningPlan(runs, today);
  const who = first(client.name);
  const day = addDays(end, 1);
  const then = next
    ? next.startsOn === day
      ? `from ${mealDate(day)} “${next.name}” starts.`
      : `from ${mealDate(day)} ${who} has no meal plan until “${next.name}” starts on ${mealDate(next.startsOn)}.`
    : `from ${mealDate(day)} ${who} has no meal plan.`;
  const gone = [...(over ? [`Replaces “${over.name}” from ${mealDate(start)}.`] : []), ...(never.length ? [`${list(never.map((r) => `“${r.name}” (from ${mealDate(r.startsOn)})`))} will not start.`] : [])];
  return {
    now: on ? { title: on.name, sub: on.startsOn > today ? `starts ${mealDate(on.startsOn)}` : `ends ${mealDate(on.endsOn)}` } : { title: 'No meal plan', sub: '' },
    warn: gone.length ? `${gone.join(' ')} ${(over ? 1 : 0) + never.length === 1 ? 'It does' : 'They do'} not come back: ${then}` : null,
    after: then[0]!.toUpperCase() + then.slice(1),
  };
}

/** "Average 1,100 kcal, lowest day 980. Lowest recommended for Jordan is 1,200." */
export function lowWords(d: SovaMealDraft, low: LowCalories): string {
  return `Average ${kcalWords(low.average)} kcal, lowest day ${kcalWords(low.lowest.kcal)}. Lowest recommended for ${lowWho(d, low)} is ${kcalWords(low.floor)}.`;
}
/** "Very low: 1,100 kcal average, under Jordan's recommended 1,200. You ticked this." */
export function lowAgain(d: SovaMealDraft, low: LowCalories): string {
  const what = low.averageLow ? `${kcalWords(low.average)} kcal average` : `${kcalWords(low.lowest.kcal)} kcal on the lowest day`;
  return `Very low: ${what}, under ${lowWho(d, low)}’s recommended ${kcalWords(low.floor)}. You ticked this.`;
}
const lowWho = (d: SovaMealDraft, low: LowCalories) => first(d.clients.find((c) => c.id === low.clientId)?.name ?? 'this client');

export const doneWords = (d: SovaMealDraft, start: IsoDate): string => `${d.plan.name} is set for ${whoWords(d.clients)} from ${draftDayName(start)}.`;
export const cancelMealWords = (d: SovaMealDraft | null): string =>
  d?.unsure ? 'Cancelled. The last try got no answer, so check the client’s nutrition page: it may have been assigned.' : 'Cancelled. Nothing changed.';

/** Ending: the plan it is about, its last day, and what the client sees. */
export type EndView = { run: MealRun; lastDay: IsoDate; started: boolean; sub: string; now: string; next: string; words: string };
export function endView(client: SovaClient, runs: readonly MealRun[], today: IsoDate): EndView | null {
  const run = runningPlan(runs, today);
  if (!run) return null;
  const who = first(client.name);
  const started = run.startsOn <= today;
  const short = (d: IsoDate) => mealDate(d).replace(/^(\d+ [A-Z][a-z]{2}).*/, '$1');
  const lastDay = started ? today : addDays(run.startsOn, -1);
  const later = runs.filter((r) => r.startsOn > today && r !== run && r.endsOn >= r.startsOn).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
  const none = later ? `there is no meal plan until “${later.name}” starts on ${mealDate(later.startsOn)}.` : 'there is no meal plan.';
  return {
    run,
    lastDay,
    started,
    sub: `${client.name} · ${started ? 'running to' : 'starts'} ${mealDate(started ? run.endsOn : run.startsOn)}`,
    now: started ? `Ends ${short(run.endsOn)}` : `Starts ${short(run.startsOn)}`,
    next: started ? 'Ends today' : 'Never starts',
    words: started ? (run.endsOn === today ? `This is already its last day. ${who} keeps today’s meals.` : `${who} keeps today’s meals. From tomorrow ${later?.startsOn === addDays(today, 1) ? `“${later.name}” starts.` : none}`) : `It is taken off ${who}’s calendar before it starts, so ${none}`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The chat around the cards

/** What a few exact words mean while a plan is open: no question to the model needed. A "yes" never confirms. */
export function typedMealStep(text: string, card: MealCard | undefined): 'cancel' | 'assign' | null {
  if (!card) return null;
  const t = normalizeSearchText(text);
  if (t === 'cancel' && ['draft', 'swap', 'check', 'short', 'start', 'low', 'confirm', 'end'].includes(card.kind)) return 'cancel';
  return card.kind === 'draft' && ['looks good', 'looks good assign it', 'assign it', 'assign'].includes(t) ? 'assign' : null;
}

const QUESTIONS: readonly string[] = ['ask', 'which', 'nobody', 'clients', 'norecipes'];
/** The quiet line on a card that is no longer the live one. */
export function staleMealLine(card: MealCard, next: MealCard | undefined): string {
  if (!next) return 'Continued below';
  if (QUESTIONS.includes(card.kind)) return 'Answered';
  if (next.kind === 'draft') return 'Replaced by a newer draft';
  if (card.kind === 'confirm' && next.kind === 'done') return 'Confirmed';
  if (card.kind === 'end' && next.kind === 'ended') return 'Confirmed';
  if (card.kind === 'confirm' && next.kind === 'confirm') return 'Replaced by a newer card';
  if (next.kind === 'cancelled') return 'Cancelled';
  return 'Continued below';
}

type WithDraft = Extract<MealCard, { draft: SovaMealDraft | null }> & { draft: SovaMealDraft };
const lastWithDraft = (cards: readonly MealCard[]) => cards.filter((c): c is WithDraft => 'draft' in c && c.draft !== null).at(-1);
/** The plan the chat is working on. */
export const currentMeal = (cards: readonly MealCard[]): SovaMealDraft | null => lastWithDraft(cards)?.draft ?? null;
/** Unsaved and not cancelled: what leaving would lose. Ending a plan in between does not change that. */
export function mealToLose(cards: readonly MealCard[]): SovaMealDraft | null {
  const c = lastWithDraft(cards);
  return c && c.kind !== 'cancelled' && c.kind !== 'done' && !isSavedPlan(c.draft) ? c.draft : null;
}

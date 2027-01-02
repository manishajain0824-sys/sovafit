import { resolveDistanceUnit, type DistanceUnit, type Units } from '../units/units';

// Sova's two kinds of switch (design spec, section 2 item 20; drawing swapunits-v1): who may swap workouts, and the
// coach's own units. What a change would do, in words, worked out by code from what is saved now. Nothing here goes to
// the model, and nothing here writes. A text instead of a card: there is nothing to change.

export type SwapAsk = { kind: 'swap'; on: boolean };
export type UnitsAsk = { kind: 'units'; weight?: Units; distance?: DistanceUnit };
export type SwitchAsk = SwapAsk | { kind: 'swap_all' } | UnitsAsk;

/** Clients with swaps off now, how many are on, and how many turned the assistant off (never named, never changed). */
export type SwapAllFacts = { names: string[]; already: number; aiOff: number; mark: string };
/** As saved: `distance` is null until the coach picks one. */
export type UnitsFacts = { weight: Units; distance: DistanceUnit | null };

export type SwitchCard = {
  ask: SwitchAsk;
  /** What the database checks again at Confirm; null when there is nothing to check. */
  mark: string | null;
  label: string;
  row: { title: string; sub: string | null } | null;
  /** In pairs: now, new. */
  was: { label: string; text: string }[];
  lines: string[];
  warning: string | null;
  /** Said under the warning. */
  after: string | null;
  /** A choice that starts ticked. */
  tick: string | null;
  confirm: string;
  /** A tap that draws the card again with the distance left alone. */
  keep: { label: string; ask: UnitsAsk } | null;
  /** For the line after Confirm. */
  done: string;
  /** Everyone's card: who it was for, to say what changed since. */
  names: string[];
};

const first = (name: string) => name.split(' ')[0] || name;
const CAN = 'swap today’s workout for any workout in their program.';
const ONLY = 'can only swap on days where you added alternates.';
const IN_APP = 'They will see it in the app.';
const BASE = { mark: null, row: null, was: [], warning: null, after: null, tick: null, confirm: 'Confirm', keep: null, names: [] };
const clients = (n: number) => `${n} client${n === 1 ? '' : 's'}`;
const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export function swapCard(name: string, on: boolean, now: boolean): SwitchCard | string {
  const who = first(name);
  if (on === now) return on ? `${who} can already swap workouts. Nothing to change.` : `${who}’s workout swaps are already off. Nothing to change.`;
  const seen = `${who} will see this in the app.`;
  return {
    ...BASE,
    ask: { kind: 'swap', on },
    label: 'Workout swaps',
    row: { title: name, sub: 'Client can swap workouts' },
    was: [{ label: 'Now', text: now ? 'On' : 'Off' }, { label: 'New', text: on ? 'On' : 'Off' }],
    lines: on ? [`On: ${who} can ${CAN}`, seen] : [`Off: ${who} ${ONLY}`],
    warning: on ? null : `A swap ${who} has picked for today but not done is removed.`,
    after: on ? null : seen,
    done: on ? `${who} can ${CAN}` : `${who} ${ONLY}`,
  };
}

/** `before`: the card this one replaces, when the clients changed before Confirm. */
export function swapAllCard({ names, already, aiOff, mark }: SwapAllFacts, before?: SwitchCard): SwitchCard | string {
  const left = aiOff ? `${clients(aiOff)} ${aiOff === 1 ? 'has' : 'have'} turned off AI for their data, so Sova leaves them as they are.` : null;
  const n = names.length;
  if (n === 0) {
    if (left) return `${already ? 'Your other clients can already swap workouts. ' : ''}${left} Nothing to change.`;
    return already ? 'All your clients can already swap workouts. Nothing to change.' : 'You have no clients yet. Nothing to change.';
  }
  const gone = before ? before.names.length - n : 0;
  const changed =
    gone > 0 && names.every((x) => before!.names.includes(x))
      ? `${COUNT[gone] ?? gone} of these clients ${gone === 1 ? 'was' : 'were'} switched on since I drafted this. Check again.`
      : 'Your clients changed since I drafted this. Check again.';
  return {
    ...BASE,
    ask: { kind: 'swap_all' },
    mark,
    label: 'Workout swaps for all clients',
    row: { title: `Turns swaps on for ${clients(n)}`, sub: already ? `${already} ${already === 1 ? 'is' : 'are'} already on` : null },
    lines: [...(before ? [changed, names.join(', ')] : [names.join(', '), `Each one can ${CAN}`]), ...(left ? [left] : [])],
    warning: `This replaces their Off, even if you chose it on purpose. ${IN_APP}`,
    tick: 'Also use this for new clients',
    confirm: `Turn on for ${n}`,
    done: `Turned on for ${clients(n)}${already ? ` (${already} ${already === 1 ? 'was' : 'were'} already on)` : ''}.`,
    names,
  };
}

/** The mark of the units a card was drawn from; the same text in assistant_set_my_units. */
const unitsMark = (f: UnitsFacts) => `${f.weight}|${f.distance ?? ''}`;
export const unitWord = (u: Units | DistanceUnit) => (u === 'mi' ? 'miles' : u);

/** `again`: the units changed after the card was drawn and before Confirm. */
export function unitsCard(ask: UnitsAsk, now: UnitsFacts, again = false): SwitchCard | string {
  const weight = ask.weight ?? now.weight;
  const was = resolveDistanceUnit(now.distance, now.weight);
  const distance = ask.distance ?? resolveDistanceUnit(now.distance, weight);
  const heavy = weight !== now.weight;
  const far = distance !== was;
  const seen = (w: boolean, d: boolean) => [w ? `weight in ${unitWord(weight)}` : '', d ? `distance in ${unitWord(distance)}` : ''].filter(Boolean).join(' and ');
  if (!heavy && !far) return `You already see ${seen(!!ask.weight, !!ask.distance)}. Nothing to change.`;
  const follows = heavy && far && !ask.distance;
  return {
    ...BASE,
    ask,
    mark: unitsMark(now),
    label: 'Your units',
    row: heavy && far ? { title: 'What you see', sub: 'Weight and distance' } : null,
    was: [
      ...(heavy ? [{ label: 'Weight now', text: unitWord(now.weight) }, { label: 'New', text: unitWord(weight) }] : []),
      ...(far ? [{ label: 'Distance now', text: unitWord(was) }, { label: 'New', text: unitWord(distance) }] : []),
    ],
    lines: [
      ...(again ? ['Your units changed since I drafted this. Check again.'] : []),
      `${follows ? 'Distance follows weight because you haven’t picked it yourself. ' : !heavy ? `Weight stays ${unitWord(weight)}. ` : !far ? `Distance stays ${unitWord(distance)}. ` : ''}Saved numbers don’t change.`,
    ],
    keep: follows ? { label: `Keep ${unitWord(was)}`, ask: { ...ask, distance: was } } : null,
    done: `You now see ${seen(heavy, far)}.`,
  };
}

/** What Sova says once it is saved. `ticked`: the card's choice, for a card that has one. */
export const doneSwitch = (card: SwitchCard, ticked: boolean): string => `Done. ${card.done}${card.tick && ticked ? ' New clients start with it on.' : ''}`;

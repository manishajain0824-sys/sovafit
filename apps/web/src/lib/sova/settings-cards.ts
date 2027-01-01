import { addDays, draftDayName, normalizeSearchText, startOfWeek, TEMP_GOAL_MAX_DAYS, type IsoDate, type SettingsCard, type SwitchCard } from '@caltracker/shared';
import type { NutritionWish, SettingsInput, SettingsStep, SettingsWish } from './settings';
import type { PersonRow } from './skill-base';
import type { SovaClient } from './tools';

// The settings cards in the chat (drawings settings-v2 and swapunits-v1): the steps the skill ends on, and the ones that follow from taps.

export type SettingsChatCard =
  | SettingsStep
  /** "Show my clients", after a name nobody has. */
  | { kind: 'clients'; people: PersonRow[]; ask: SettingsWish }
  | { kind: 'cancelled'; client: SovaClient | null; ask: SettingsWish }
  | { kind: 'done'; client: SovaClient; card: SettingsCard }
  /** Workout swaps or units are saved. `ticked`: "Also use this for new clients". */
  | { kind: 'switched'; client: SovaClient | null; card: SwitchCard; ticked: boolean };

const first = (name: string) => name.split(' ')[0] || name;

/** The change a follow-up question would be about. */
export function openSettings(card: SettingsChatCard | undefined): SettingsInput['card'] {
  switch (card?.kind) {
    case 'card':
    case 'switch':
      return { client: card.client, ask: card.card.ask };
    case 'stop':
    case 'cancelled':
      return { client: card.client, ask: card.ask };
    case 'which':
    case 'nobody':
    case 'clients':
      return { client: null, ask: card.ask };
    case 'pick':
      return { client: null, ask: { kind: 'units' } };
    default:
      return null;
  }
}

/** "Cancel", typed while a card is open, needs no model. A typed "yes" never confirms. */
export const typedSettingsCancel = (text: string, card: SettingsChatCard | undefined): SettingsChatCard | null =>
  (card?.kind === 'card' || card?.kind === 'switch') && normalizeSearchText(text) === 'cancel' ? { kind: 'cancelled', client: card.client, ask: card.card.ask } : null;

/** The quiet line on a card that is no longer the live one. */
export const staleSettingsLine = (next: SettingsChatCard | undefined): string => (next?.kind === 'cancelled' ? 'Cancelled' : next?.kind === 'done' || next?.kind === 'switched' ? 'Confirmed' : 'Replaced by a newer card');

/** The same change next week, Monday to Sunday. */
export function nextWeek(ask: NutritionWish, today: IsoDate): NutritionWish {
  const start = addDays(startOfWeek(today), 7);
  return ask.kind === 'temporary' ? { ...ask, start, end: addDays(start, 6) } : ask.kind === 'week' ? { ...ask, start } : ask;
}

/** Why two picked days can't be used, or null. */
export function datesProblem(start: string, end: string, today: IsoDate): string | null {
  if (!start || !end) return 'Pick both dates.';
  if (start < today) return 'Pick dates from today.';
  if (end < start) return 'The last day is before the first.';
  return end > addDays(start, TEMP_GOAL_MAX_DAYS - 1) ? `A temporary goal can be at most ${TEMP_GOAL_MAX_DAYS} days.` : null;
}

export function doneSettings(client: SovaClient, { ask, sub }: SettingsCard): string {
  const who = first(client.name);
  if (ask.kind === 'calories') return `${who}’s daily target is now ${ask.calories.toLocaleString('en-US')} kcal.`;
  if (ask.kind === 'temporary') return `${who}’s temporary goal is set: ${ask.calories.toLocaleString('en-US')} kcal, ${sub}.`;
  return `${who}’s new week plan starts ${draftDayName(ask.start)}.`;
}

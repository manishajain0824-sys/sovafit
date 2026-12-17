// I1 client Today cards (protein ideas, training day): pure rules, unit tested. A card shows only when the coach's
// automation for it is ON, and "Not today" / "Got it" hides it for that calendar day only (it is back tomorrow).
import { textProblems, type IsoDate } from '@caltracker/shared';
import { I1_TEXT } from './i1-cards-text';

export type I1CardId = 'protein_ideas' | 'training_day';
const CARD_IDS: readonly I1CardId[] = ['protein_ideas', 'training_day'];

/** Which cards the coach has switched on for this client (server answer; both false when unknown or offline). */
export type I1Switches = { proteinIdeas: boolean; trainingDay: boolean };
export const NO_SWITCHES: I1Switches = { proteinIdeas: false, trainingDay: false };

/** Cards put away, and the day that was: only that day counts. */
export type I1Hidden = { day: IsoDate; cards: I1CardId[] };

/** Per user on this phone; forgotten on Sign out with the other caltracker.* keys. */
export const i1HiddenKey = (userId: string) => `caltracker.i1CardsHidden.${userId}`;

/** The cards hidden today: anything saved for another day, or unreadable, counts as none. */
export function parseHidden(raw: string | null, today: IsoDate): I1CardId[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return [];
    const { day, cards } = v as { day?: unknown; cards?: unknown };
    if (day !== today || !Array.isArray(cards)) return [];
    return CARD_IDS.filter((c) => cards.includes(c));
  } catch {
    return [];
  }
}

/** The value to save after hiding `card` today (older days are dropped). */
export function hideForToday(current: readonly I1CardId[], card: I1CardId, today: IsoDate): I1Hidden {
  return { day: today, cards: CARD_IDS.filter((c) => c === card || current.includes(c)) };
}

export const proteinCardVisible = (a: { switches: I1Switches; hidden: readonly I1CardId[] }): boolean =>
  a.switches.proteinIdeas && !a.hidden.includes('protein_ideas');

/** Training-day card: automation ON, today's plan day is a Training day with a kcal target, and not put away today. */
export function trainingCardVisible(a: { switches: I1Switches; hidden: readonly I1CardId[]; dayKind: string | null; kcal: number | null }): boolean {
  return a.switches.trainingDay && !a.hidden.includes('training_day') && a.dayKind === 'training' && a.kcal !== null && a.kcal > 0;
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

export type TrainingCardText = { label: string; body: string; note: string; primary: string; dismiss: string };

/** The card's words. The workout name is the coach's own text, so it is used only if the whole note passes the client wording rules. */
export function trainingCardText(kcal: number, workoutName: string | null): TrainingCardText {
  const name = workoutName?.trim() ?? '';
  const named = name ? fill(I1_TEXT.trainingNote, { workout: name }) : null;
  const ok = named !== null && textProblems({ audience: 'client', title: I1_TEXT.trainingLabel, body: named }).length === 0;
  return {
    label: I1_TEXT.trainingLabel,
    body: fill(I1_TEXT.trainingBody, { kcal: Math.round(kcal).toLocaleString('en-US') }),
    note: ok ? named : I1_TEXT.trainingNoteNoName,
    primary: I1_TEXT.trainingPrimary,
    dismiss: I1_TEXT.trainingDismiss,
  };
}

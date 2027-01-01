import { z } from 'zod';
import { blankless, Day, num, WEEKDAY_WORDS, words } from './workout-args';

// The arguments of Sova's settings tools (design spec, section 2 item 20). Three changes and one refusal; nothing else
// in Sovafit can be reached from here. The model passes on what the coach said: no sums, no day-by-day table, no dates
// worked out. The code works out the rest and draws the card.

const ClientId = z.string('must be an id from find_client').uuid('must be an id from find_client').transform((s) => s.toLowerCase());
const Kcal = (min: number, max: number) => z.preprocess((v) => (typeof v === 'string' ? v.replace(/(\d),(?=\d{3}\b)/g, '$1') : v), num(min, max, true));
const Calories = Kcal(500, 8000);
const RealDay = Day.refine((d) => d !== 'any_day', 'must be a day');

/** kcal on each higher day when the coach gives no number. */
export const WEEK_PLAN_EXTRA_KCAL = 200;

export const SetCaloriesArgs = z.preprocess(blankless, z.strictObject({ client_id: ClientId, calories: Calories }));
export const SetTemporaryGoalArgs = z.preprocess(blankless, z.strictObject({ client_id: ClientId, calories: Calories, start: RealDay, end: RealDay }));
export const SetWeekPlanArgs = z.preprocess(
  blankless,
  z.strictObject({
    client_id: ClientId,
    higher_days: z
      .array(z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(WEEKDAY_WORDS, 'must be a weekday, like monday')), 'must be a list of weekdays')
      // ISO weekdays, Monday = 1.
      .transform((days) => [...new Set(days.map((d) => WEEKDAY_WORDS.indexOf(d) || 7))].sort((a, b) => a - b))
      .refine((days) => days.length >= 1 && days.length <= 3, 'give 1 to 3 weekdays'),
    extra_calories: Kcal(20, 1200).default(WEEK_PLAN_EXTRA_KCAL),
    start: RealDay.optional(),
  }),
);
export const CANNOT_CHANGE = ['my_sign_in', 'my_subscription', 'client_sign_in'] as const;
export const CannotChangeArgs = z.preprocess(blankless, z.strictObject({ about: z.enum(CANNOT_CHANGE, `must be ${CANNOT_CHANGE.join(', ')}`), client_name: words(80).optional() }));
export type CannotChange = (typeof CANNOT_CHANGE)[number];

/** True when the coach typed this number themselves ("2,200", "2200", "2.2k"): Sova never picks a client's calories. */
export function numberSaid(n: number, coachWords: string): boolean {
  return [...coachWords.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?(\s?k\b)?/gi)].some((m) => Math.round(parseFloat(m[0].replace(/,/g, '')) * (m[1] ? 1000 : 1)) === n);
}

// The coach's own clear words, so the settings tools are open from the question's first call. A wrong yes only adds the
// tools; a wrong no costs a call.
const CHANGE = /\b(set|change|make|give|put|raise|increase|lower|drop|cut|reduce|bump|move|update|adjust|add|more|extra|higher|reset|turn|cancel|stop|end|pause|renew|upgrade|downgrade|remove|switch|edit)\b/i;
const TARGET = /\b(calorie|kcal|nutrition|daily|macro)s?\b[^.?!]{0,20}\b(target|goal|number)s?\b|\b(targets?|goals?)\b[^.?!]{0,20}\d|\b(temporary|temp) (goal|target|calories)\b|\bweek(ly)? (plan|calories)\b/i;
const FOR_DATES = /\b\d(,?\d{3}|\.\d\s?k)\b.*\b(from|until|till|between)\b/i;
const WEEKDAYS = '(mon|tues|wednes|thurs|fri|satur|sun)days?';
const BY_DAY = new RegExp(`\\b(more|extra|higher)\\b.*\\b((training|workout|gym) days?|${WEEKDAYS})\\b`, 'i');
const ACCOUNT = /\b(password|passkeys?|authenticator|two-step|2fa|sign-?in|log-?in|subscription|billing|payment (card|method))\b|['’]s e-?mail\b|\bmy e-?mail\b/i;
const OTHER_SKILL = /\b((meal|food|diet|eating) ?plan|menu|recipes?|workout for|exercises?|sets|reps|\d+\s*[x×]\s*\d+|leg day|push day|pull day)\b/i;
const NOT_A_CHANGE = /^\s*(how|where|when|why|what|which|who|did|does|do|is|are|has|have|can i)\b|\b(message|reply|write to|tell|ask|check-?in|summar\w+)\b/i;
/** "Set Jordan's calorie target to 2,200", "Change my password": clear enough to open the settings tools without asking the model. */
export function wantsSettings(question: string): boolean {
  if (!CHANGE.test(question) || NOT_A_CHANGE.test(question) || OTHER_SKILL.test(question)) return false;
  return TARGET.test(question) || FOR_DATES.test(question) || BY_DAY.test(question) || ACCOUNT.test(question);
}

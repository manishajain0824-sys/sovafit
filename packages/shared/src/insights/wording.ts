// Wording for the ready-made automations and insights (A1/I1 plan "Wording rules", owner decisions 15 Dec 2026).
// Client text is an invitation, neutral or positive, never about weight, eating, effort or counts of misses. Coach text
// states facts and the period, never a cause. Pure; the database repeats the banned-word check for coach edits.

import { BANNED_WORDS } from '../food/day-feedback';

/** N3's banned words plus the ones added for A1/I1. */
export const INSIGHT_BANNED_WORDS = [
  ...BANNED_WORDS,
  'lazy',
  'fail',
  'failure',
  'slacking',
  'gave up',
  'excuse',
  'excuses',
  'overweight',
  'fat',
  'should have',
  'too much',
  'disappointing',
  'you ate',
  // Health-claim words from the safety wording (#445): never diagnose, treat, cure or promise rehab / safety.
  'diagnose',
  'diagnosis',
  'treat',
  'treatment',
  'cure',
  'rehab',
  'rehabilitation',
  'fix your',
  'safe for',
] as const;

/**
 * The regex source for one banned word: whole words only, spaces match any whitespace, and the last word also matches
 * its endings (s, es, ed, ing, ings; a word ending in "e" also loses it: cure -> curing, cured). Mirror this in SQL.
 */
export function bannedWordPattern(word: string): string {
  const parts = word.split(' ');
  const last = parts.pop() as string;
  const tail = last.endsWith('e')
    ? `(?:${last}(?:s|d|es|ed|ing|ings)?|${last.slice(0, -1)}(?:ed|ing|ings))`
    : `${last}(?:s|es|ed|ing|ings)?`;
  return [...parts, tail].join('\\s+');
}

/** The first banned word in `text` (whole words with endings, any case), or null. */
export function findInsightBannedWord(text: string): string | null {
  const lower = text.toLowerCase().replace(/[’']/g, "'");
  for (const w of INSIGHT_BANNED_WORDS) {
    if (new RegExp(`(^|[^a-z])${bannedWordPattern(w)}($|[^a-z])`).test(lower)) return w;
  }
  return null;
}

/** Coach text never claims a cause. */
export const CAUSAL_PHRASES = ['because', 'caused', 'causing', 'due to', 'as a result', 'led to', 'leads to', 'reason'] as const;
export function findCausalPhrase(text: string): string | null {
  const lower = text.toLowerCase();
  return CAUSAL_PHRASES.find((p) => new RegExp(`(^|[^a-z])${p.replaceAll(' ', '\\s+')}($|[^a-z])`).test(lower)) ?? null;
}

/** Topics a client message never touches (weight, body, eating less, effort, miss counts, health data). */
export const CLIENT_FORBIDDEN_TOPICS = [
  'weight',
  'weigh',
  'body fat',
  'kg',
  'lbs',
  'under-eat',
  'eating less',
  'under target',
  'below target',
  'behind',
  'missed',
  'miss',
  'declin',
  'effort',
  'sleep',
  'heart rate',
] as const;
export function findClientForbiddenTopic(text: string): string | null {
  const lower = text.toLowerCase();
  return CLIENT_FORBIDDEN_TOPICS.find((t) => lower.includes(t)) ?? null;
}

/** Who may see a rule's result. Weight, intake, effort, sleep and attendance findings are the coach's only. */
export type Audience = 'coach' | 'client';

export const RULE_IDS = [
  'checkin',
  'checkin_reminder',
  'missed_session',
  'quiet_week',
  'rescan',
  'weekday_misses',
  'harder_same_load',
  'lower_output_intake',
  'protein_under',
  'logging_dropped',
  'weight_vs_plan',
  'sleep_shift',
  'new_scan',
  'training_day',
  'training_rest_suggestion',
  'checkin_draft',
] as const;
export type RuleId = (typeof RULE_IDS)[number];

/** Every rule produces a coach signal; `client` lists the rules that may ALSO send a (neutral, positive) client nudge. */
export const RULE_AUDIENCE: Record<RuleId, readonly Audience[]> = {
  checkin: ['client'],
  checkin_reminder: ['client'],
  missed_session: ['client'],
  quiet_week: ['coach', 'client'],
  rescan: ['coach', 'client'],
  weekday_misses: ['coach'],
  harder_same_load: ['coach'],
  lower_output_intake: ['coach'],
  protein_under: ['coach', 'client'],
  logging_dropped: ['coach'],
  weight_vs_plan: ['coach'],
  sleep_shift: ['coach'],
  new_scan: ['coach'],
  training_day: ['client'],
  training_rest_suggestion: ['coach'],
  checkin_draft: ['coach'],
};

export function mayReachClient(rule: RuleId): boolean {
  return RULE_AUDIENCE[rule].includes('client');
}

export type AutomationText = { audience: Audience; title: string; body: string };

/** Client messages. `{workout}`, `{kcal}` are filled by fillText. Luis approves the final copy. */
export const CLIENT_TEXT = {
  checkin_sent: { audience: 'client', title: 'Your weekly check-in', body: 'Your coach sent your weekly check-in.' },
  checkin_reminder: { audience: 'client', title: 'Check-in', body: 'Your check-in is waiting whenever you have a minute.' },
  session_waiting: { audience: 'client', title: "Yesterday's workout", body: "Yesterday's {workout} is still waiting. Want to move it?" },
  quiet_week: { audience: 'client', title: 'Checking in', body: "We haven't seen you in a few days. Anything your coach can help with?" },
  rescan: { audience: 'client', title: 'Time for a new scan', body: 'A fresh scan helps your coach keep your plan on track.' },
  protein_ideas: { audience: 'client', title: 'Protein ideas for today', body: 'Here are a few easy ideas to add protein today.' },
  training_day: { audience: 'client', title: 'Training day', body: 'Training day: your target today is {kcal} kcal.' },
  // I1-10 weekly draft: the coach edits it and presses Send; it is never sent on its own.
  weekly_draft: { audience: 'client', title: 'Weekly check-in', body: 'Hi {name}, thanks for this week: {done} {sessions} done. How are you feeling about next week?' },
  weekly_draft_quiet: { audience: 'client', title: 'Weekly check-in', body: 'Hi {name}, how did this week go for you? Anything I can help with for next week?' },
} as const satisfies Record<string, AutomationText & { audience: 'client' }>;

/** Coach messages: facts, the period, "in the same week"; never a cause. `{...}` slots are filled by fillText. */
export const COACH_TEXT = {
  weekday_misses: {
    audience: 'coach',
    title: 'Same-weekday pattern',
    body: '{weekday} sessions: {missed} of the last {window} were not completed ({dates}). Other days: {rate}% done. Areas to check: availability, schedule, motivation.',
  },
  harder_same_load: {
    audience: 'coach',
    title: 'Felt harder at the same load',
    body: 'Felt {feel} twice at the same load ({load}) in {workout}. Their usual for this workout is {median}.',
  },
  lower_output_intake: {
    audience: 'coach',
    title: 'Lower output and lower logged intake',
    body: 'These happened in the same week: training at {outputShare}% of their 4-week baseline, and logged intake at {intakeShare}% of target on {days} logged days.',
  },
  protein_under: {
    audience: 'coach',
    title: 'Protein under target',
    body: 'Protein was under 80% of target on {under} of the last {logged} logged days.',
  },
  logging_dropped: {
    audience: 'coach',
    title: 'Logging dropped',
    body: 'Food logged on {last} of the last 7 days, after {earlier} of 7 in each of the 3 weeks before.',
  },
  weight_vs_plan: {
    audience: 'coach',
    title: 'Weight vs plan',
    body: 'Over 3 weeks the 7-day average moved {actual} kg a week, against a planned {planned} kg a week. {weighIns} weigh-ins.',
  },
  weight_not_enough: {
    audience: 'coach',
    title: 'Weight vs plan',
    body: 'Not enough data yet: {weighIns} weigh-ins and {loggedDays} logged days in the last 3 weeks.',
  },
  sleep_shift: {
    audience: 'coach',
    title: 'Sleep and harder sessions',
    body: 'Less sleep and harder-feeling sessions in the same week: {recent} h a night against their usual {baseline} h.',
  },
  new_scan: { audience: 'coach', title: 'New scan', body: 'New scan: check targets in the calculator.' },
  training_rest_suggestion: {
    audience: 'coach',
    title: 'Consider the Training / rest pattern',
    body: '{count} Hard or Max sessions a week for 2 weeks. You could try the Training / rest pattern. Their day targets stay as they are.',
  },
} as const satisfies Record<string, AutomationText & { audience: 'coach' }>;

/** Fill `{slot}` placeholders; a missing value stays empty rather than printing "undefined". */
export function fillText(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

/** Problems with one message, or [] when it is fine for its audience. Used by tests and by the coach-edit check. */
export function textProblems(t: AutomationText): string[] {
  const out: string[] = [];
  for (const s of [t.title, t.body]) {
    const banned = findInsightBannedWord(s);
    if (banned) out.push(`banned word: ${banned}`);
    if (t.audience === 'client') {
      const topic = findClientForbiddenTopic(s);
      if (topic) out.push(`client text mentions: ${topic}`);
    } else {
      const causal = findCausalPhrase(s);
      if (causal) out.push(`coach text claims a cause: ${causal}`);
    }
  }
  return out;
}

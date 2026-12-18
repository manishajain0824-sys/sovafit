// One entry per automation key: who gets it, whether it starts on, its settings, wording and slots. Pure data; the
// Automations page (web), the Today cards (mobile) and the database parity test read it. The database stays the
// authority for limits (private.automation_defaults / automation_check_params): the parity test in
// test/insights/automation-catalogue.test.ts fails when they drift. Plan: automation-system-inventory (PR 2) and
// landmark-messages-spec (L1, MJ's answers 18 Dec 2026).

import { CLIENT_TEXT } from './wording';

export type AutomationGroup = 'Client messages' | 'Coach alerts';

/**
 * live     = a row in automation_settings (key is in private.automation_defaults / check_params today).
 * schedule = runs from its own table (checkin_schedules), not automation_settings.
 * planned  = decided, not in the database yet (landmark L2-L4). `since` marks the loop that added a live key: energy (E3/E6) or the P3 reminders (p3).
 */
export type AutomationStatus = 'live' | 'schedule' | 'planned';

export type AutomationParam =
  | { type: 'bool'; default: boolean; label: string }
  /** `optional`: the database has no default for it (unset = every day); `default` is only the editor's starting value. */
  | { type: 'int'; default: number; min: number; max: number; unit: string; label: string; optional?: boolean }
  | { type: 'enum'; default: string; options: readonly string[]; label: string };

export type AutomationVariant = { title: string; body: string };

export type AutomationEntry = {
  key: string;
  audience: 'client' | 'coach';
  group: AutomationGroup;
  status: AutomationStatus;
  /** Energy loop that introduces the key . */
  since?: 'e3' | 'e6' | 'p3';
  defaultOn: boolean;
  /** Off until the coach has written (or saved) their own text; the built-in text is only a suggestion. */
  requiresCoachWording: boolean;
  /** Warn, never block, banned words in coach-written text (MJ 18 Dec); built-in text is always checked. */
  wordingCheck: 'block' | 'warn';
  params: Record<string, AutomationParam>;
  /** Safe `{slot}` placeholders for the wording. Clients never get numbers or health data. */
  slots: readonly string[];
  /** Built-in wording suggestions (first = what the database sends today for live keys). Empty = coach writes it. */
  variants: readonly AutomationVariant[];
  pushAllowed: boolean;
  label: string;
  description: string;
  /** Milestones: the line the coach sees, with "Message {client_name}" on it (optional extra). */
  coachLine?: string;
  /** Milestones: the fixed levels this key fires at (not a coach setting). */
  levels?: readonly number[];
};

const CLIENT_SLOTS = ['first_name', 'coach_first_name'] as const;
const push = (): AutomationParam => ({ type: 'bool', default: false, label: 'Also send a push notification' });
const audienceParam = (): AutomationParam => ({
  type: 'enum',
  default: 'all',
  options: ['all', 'chosen'],
  label: 'Send to all clients or only chosen clients',
});

type Base = Pick<AutomationEntry, 'key' | 'label' | 'description' | 'variants'> & Partial<AutomationEntry>;

function client(e: Base): AutomationEntry {
  return {
    audience: 'client',
    group: 'Client messages',
    status: 'live',
    defaultOn: false,
    requiresCoachWording: false,
    wordingCheck: 'block',
    params: {},
    slots: CLIENT_SLOTS,
    pushAllowed: true,
    ...e,
  };
}

function coach(e: Base): AutomationEntry {
  return {
    audience: 'coach',
    group: 'Coach alerts',
    status: 'planned',
    defaultOn: true,
    requiresCoachWording: false,
    wordingCheck: 'block',
    params: {},
    slots: ['client_name'],
    pushAllowed: false,
    ...e,
  };
}

/** A client-facing milestone: off until the coach writes the message and switches it on (MJ, 18 Dec). */
function milestone(
  e: Base & { coachLine: string; levels?: readonly number[]; slots?: readonly string[] },
): AutomationEntry {
  return client({
    status: 'planned',
    requiresCoachWording: true,
    wordingCheck: 'warn',
    pushAllowed: true,
    ...e,
    params: { audience: audienceParam(), push: push(), coach_alert: { type: 'bool', default: false, label: 'Also alert me' } },
  });
}

export const AUTOMATION_CATALOGUE: readonly AutomationEntry[] = [
  // Client messages: reminders that exist today
  client({
    key: 'checkin',
    status: 'schedule',
    label: 'Check-in',
    description: 'Sends the check-in form on the day and time you pick, every 1 to 4 weeks.',
    params: { every_weeks: { type: 'int', default: 2, min: 1, max: 4, unit: 'weeks', label: 'Repeat every' } },
    // Cadence-neutral text (the database still says "weekly" until inventory L2).
    variants: [
      { title: 'Your check-in', body: 'Your coach sent your check-in.' },
      { title: 'Check-in time', body: 'A few quick questions from {coach_first_name}, whenever you have a minute.' },
    ],
  }),
  client({
    key: 'checkin_reminder',
    label: 'Check-in reminder',
    description: 'A gentle reminder when a check-in has not been answered yet.',
    params: { delay_hours: { type: 'int', default: 24, min: 12, max: 72, unit: 'hours', label: 'Remind after' } },
    variants: [{ title: CLIENT_TEXT.checkin_reminder.title, body: CLIENT_TEXT.checkin_reminder.body }],
  }),
  client({
    key: 'missed_session',
    label: 'Missed workout',
    description: 'The morning after a planned workout was not done, invite the client to move it.',
    params: { push: push() },
    slots: [...CLIENT_SLOTS, 'workout'],
    variants: [
      { title: CLIENT_TEXT.session_waiting.title, body: CLIENT_TEXT.session_waiting.body },
      { title: 'Ready when you are', body: '{workout} is still in your plan. Want to pick a new day?' },
    ],
  }),
  client({
    key: 'quiet_week',
    label: 'Quiet for a few days',
    description: 'A friendly hello when a client has not opened the app for a few days.',
    params: { days: { type: 'int', default: 5, min: 3, max: 14, unit: 'days', label: 'After' }, push: push() },
    variants: [{ title: CLIENT_TEXT.quiet_week.title, body: CLIENT_TEXT.quiet_week.body }],
  }),
  client({
    key: 'rescan',
    label: 'Time for a new scan',
    description: 'Invites the client to book a new body scan after a few weeks.',
    params: { weeks: { type: 'int', default: 4, min: 2, max: 12, unit: 'weeks', label: 'Every' }, push: push() },
    variants: [{ title: CLIENT_TEXT.rescan.title, body: CLIENT_TEXT.rescan.body }],
  }),
  // Client messages: new (landmark messages)
  client({
    key: 'welcome',
    status: 'planned',
    requiresCoachWording: true,
    label: 'Welcome',
    description: 'A message in your chat, sent in your name, when a new client joins. Only for clients who join after you switch it on.',
    pushAllowed: false,
    params: {
      delay_minutes: { type: 'int', default: 0, min: 0, max: 1440, unit: 'minutes', label: 'Send after joining' },
      start_checkin: { type: 'bool', default: false, label: 'Also start the default check-in schedule' },
    },
    variants: [
      {
        title: 'Welcome, {first_name}',
        body: "Hi {first_name}, I'm glad you're here. Your plan is in the app, and you can message me here any time. {coach_first_name}",
      },
      { title: 'Welcome aboard', body: 'Have a look around, {first_name}. Send me a message whenever you have a question.' },
    ],
  }),
  client({
    key: 'meals_quiet',
    status: 'planned',
    label: 'Food log reminder',
    description: 'Only for clients with food targets who were logging meals before they stopped. Never mentions amounts.',
    params: { days: { type: 'int', default: 3, min: 2, max: 7, unit: 'days', label: 'After' }, push: push() },
    variants: [
      { title: 'Food log', body: 'Your food log is here whenever you want it. Even one meal helps your coach support you.' },
      { title: 'Quick log?', body: "Adding today's meals takes a minute. Your coach is here if you have questions." },
    ],
  }),
  // Reminders (P3, migration 20261219400000): settings only, the tick sends them in P4. The database takes no push flag.
  client({
    key: 'meal_slot_reminder',
    since: 'p3',
    pushAllowed: false,
    label: 'Meal reminder',
    description: 'A nudge at a time you choose to log one meal slot (breakfast, lunch, dinner or snack). Never mentions amounts.',
    params: {
      slot: { type: 'int', default: 1, min: 1, max: 4, unit: 'slot', label: 'Meal (1 breakfast, 2 lunch, 3 dinner, 4 snack)' },
      send_minute: { type: 'int', default: 540, min: 360, max: 1260, unit: 'minutes after midnight', label: 'Send at' },
      weekday: { type: 'int', default: 1, min: 1, max: 7, unit: 'weekday', label: 'Only on this day (1 Monday to 7 Sunday; empty = every day)', optional: true },
    },
    variants: [
      { title: 'Meal log', body: 'Time to add this meal, {first_name}? Even a quick note helps.' },
      { title: 'Quick log?', body: 'Your food log is ready when you are.' },
    ],
  }),
  client({
    key: 'workout_day_reminder',
    since: 'p3',
    pushAllowed: false,
    label: 'Workout day reminder',
    description: 'On days a workout is planned, a reminder at a time you choose.',
    params: {
      send_minute: { type: 'int', default: 540, min: 360, max: 1260, unit: 'minutes after midnight', label: 'Send at' },
    },
    variants: [
      { title: 'Workout today', body: "You have a workout planned today, {first_name}. You've got this." },
      { title: 'Ready to train?', body: 'Your workout is waiting in the app.' },
    ],
  }),
  milestone({
    key: 'milestone_first_workout',
    label: 'First workout',
    description: 'When a client logs their first workout.',
    coachLine: '{client_name} logged their first workout ({workout}).',
    slots: [...CLIENT_SLOTS, 'workout'],
    variants: [{ title: 'First workout logged', body: 'Great start, {first_name}.' }],
  }),
  milestone({
    key: 'milestone_week_one',
    label: 'One week in',
    description: 'One week after a client joined.',
    coachLine: '{client_name}: one week since joining.',
    variants: [{ title: 'One week in', body: "Glad you're here, {first_name}." }],
  }),
  milestone({
    key: 'milestone_day_30',
    label: '30 days together',
    description: '30 days after a client joined.',
    coachLine: '{client_name}: 30 days since joining.',
    variants: [{ title: 'A month together', body: 'Any questions for {coach_first_name}? Reply any time.' }],
  }),
  milestone({
    key: 'milestone_workouts',
    label: 'Workout milestones',
    description: 'At 10, 50 and 100 completed workouts. You write the message; the numbers stay out of it.',
    coachLine: '{client_name} completed their {n}th workout.',
    levels: [10, 50, 100],
    variants: [],
  }),
  milestone({
    key: 'milestone_streak',
    label: 'Streak milestones',
    description: 'At 4, 8, 12, 26 and 52 weeks of training in a row. You write the message.',
    coachLine: '{client_name}: {n}-week streak.',
    levels: [4, 8, 12, 26, 52],
    variants: [],
  }),
  milestone({
    key: 'milestone_pr',
    label: 'New personal best',
    description: 'When a client sets a new personal best (one message a day at most).',
    coachLine: '{client_name}: new personal best on {exercise}.',
    slots: [...CLIENT_SLOTS, 'exercise'],
    variants: [],
  }),
  // Coach alerts: insight rules (I1) and the energy loop. Wording is owned by the rules, so no built-in variants here.
  coach({
    key: 'weekday_misses',
    defaultOn: false,
    status: 'live',
    label: 'Same weekday missed',
    description: 'A client keeps missing workouts on the same weekday.',
    params: { misses: { type: 'int', default: 4, min: 3, max: 5, unit: 'misses', label: 'Misses' }, window: { type: 'int', default: 5, min: 4, max: 6, unit: 'weeks', label: 'Out of the last' } },
    variants: [],
  }),
  coach({
    key: 'harder_same_load',
    defaultOn: false,
    status: 'live',
    label: 'Harder at the same load',
    description: 'A client rates the same load as harder, session after session.',
    params: { steps: { type: 'int', default: 2, min: 1, max: 3, unit: 'steps', label: 'Harder by' }, sessions: { type: 'int', default: 2, min: 2, max: 3, unit: 'sessions', label: 'Over' } },
    variants: [],
  }),
  coach({
    key: 'lower_output_intake',
    defaultOn: false,
    status: 'live',
    label: 'Lower output and intake',
    description: 'A client is eating and moving less than planned.',
    params: { output_pct: { type: 'int', default: 80, min: 50, max: 95, unit: '%', label: 'Output below' }, intake_pct: { type: 'int', default: 85, min: 50, max: 95, unit: '%', label: 'Intake below' }, logged_days: { type: 'int', default: 4, min: 3, max: 7, unit: 'days', label: 'Logged days' } },
    variants: [],
  }),
  coach({
    key: 'protein_under',
    defaultOn: false,
    status: 'live',
    label: 'Protein under target',
    description: 'A client keeps landing under their protein target.',
    params: { pct: { type: 'int', default: 80, min: 50, max: 95, unit: '%', label: 'Below' }, days: { type: 'int', default: 4, min: 3, max: 7, unit: 'days', label: 'For' }, client_card: { type: 'bool', default: false, label: 'Also show the client a card' } },
    variants: [],
  }),
  coach({
    key: 'logging_dropped',
    defaultOn: false,
    status: 'live',
    label: 'Logging dropped',
    description: 'A client who logged regularly has stopped.',
    variants: [],
  }),
  coach({
    key: 'weight_vs_plan',
    defaultOn: false,
    status: 'live',
    label: 'Weight off plan',
    description: 'Weight is moving against the plan.',
    params: { share_pct: { type: 'int', default: 25, min: 10, max: 50, unit: '%', label: 'Share of the plan' } },
    variants: [],
  }),
  coach({
    key: 'sleep_shift',
    defaultOn: false,
    status: 'live',
    label: 'Sleep shift',
    description: 'Sleep has shifted noticeably.',
    params: { hours: { type: 'int', default: 1, min: 1, max: 3, unit: 'hours', label: 'By' } },
    variants: [],
  }),
  coach({
    key: 'new_scan',
    defaultOn: false,
    status: 'live',
    label: 'New scan',
    description: 'A new body scan was added for a client.',
    variants: [],
  }),
  coach({
    key: 'training_rest_suggestion',
    defaultOn: false,
    status: 'live',
    label: 'Training and rest suggestion',
    description: 'A suggested change to training days.',
    params: { per_week: { type: 'int', default: 3, min: 2, max: 5, unit: 'days', label: 'Days per week' } },
    variants: [],
  }),
  coach({
    key: 'checkin_draft',
    defaultOn: false,
    status: 'live',
    label: 'Check-in draft',
    description: 'A check-in message draft is ready for you.',
    variants: [],
  }),
  coach({
    key: 'training_day',
    defaultOn: false,
    status: 'live',
    label: 'Training day',
    description: 'A suggestion about a training day.',
    variants: [],
  }),
  coach({
    key: 'extra_workout_day',
    status: 'live',
    since: 'e3',
    pushAllowed: false,
    label: 'Extra workout day',
    description: 'A client trained on a day with no workout planned.',
    params: {},
    variants: [],
  }),
  coach({
    key: 'high_day_moved',
    status: 'live',
    since: 'e6',
    pushAllowed: false,
    label: 'High day moved',
    description: 'A client moved their high-energy day.',
    params: {},
    variants: [],
  }),
  coach({
    key: 'high_day_missed',
    status: 'live',
    since: 'e6',
    pushAllowed: false,
    label: 'High day missed',
    description: 'A client missed their high-energy day.',
    params: {},
    variants: [],
  }),
];

export function automationEntry(key: string): AutomationEntry | undefined {
  return AUTOMATION_CATALOGUE.find((e) => e.key === key);
}

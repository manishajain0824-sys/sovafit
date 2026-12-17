import { feelFromScore, formatWeight, type Database, type Units } from '@caltracker/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

// I1 PR 6 (coach web): Insights and Alerts. Coach-only: clients never read these tables (RLS). The words follow
// ~/sovafit-ops/plans/ecosystem/i1-wording.md (K1-K15, W1-W8): facts and the period, "Not logged" never 0, and never a
// cause. Everything here is pure except the two loaders, which read with the coach's own token (RLS: coach of the
// workspace only); changes go through act_on_insight / act_on_weekly_draft (20261218100000_i1_insights.sql).

type Db = SupabaseClient<Database>;

export const CATEGORIES = ['attendance', 'effort', 'nutrition', 'logging', 'progress', 'recovery', 'combined', 'body'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  attendance: 'Attendance',
  effort: 'Effort',
  nutrition: 'Nutrition',
  logging: 'Logging',
  progress: 'Progress',
  recovery: 'Recovery',
  combined: 'Combined',
  body: 'Body',
};

export const isCategory = (v: unknown): v is Category => typeof v === 'string' && (CATEGORIES as readonly string[]).includes(v);

export const STATUSES = ['new', 'needs_review', 'reviewed', 'monitoring', 'resolved', 'dismissed'] as const;
export type InsightStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<InsightStatus, string> = {
  new: 'New',
  needs_review: 'Needs review',
  reviewed: 'Reviewed',
  monitoring: 'Monitoring',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

export const isClosed = (s: string): boolean => s === 'resolved' || s === 'dismissed';

export type Sufficiency = 'enough' | 'limited' | 'not_enough';
export const SUFFICIENCY_LABEL: Record<Sufficiency, string> = { enough: 'Data: Enough', limited: 'Data: Limited', not_enough: 'Not enough data' };
const asSufficiency = (v: string): Sufficiency => (v === 'enough' || v === 'limited' ? v : 'not_enough');

const asStatus = (v: string): InsightStatus => ((STATUSES as readonly string[]).includes(v) ? (v as InsightStatus) : 'needs_review');

// What the coach can do on an insight. `link`: also opens that page (the action is recorded first).
export type InsightAction = 'message' | 'send_form' | 'schedule_checkin' | 'open_calendar' | 'review_targets' | 'reviewed' | 'monitor' | 'note' | 'resolve' | 'dismiss' | 'reopen';

export const INSIGHT_ACTIONS: readonly InsightAction[] = [
  'message', 'send_form', 'schedule_checkin', 'open_calendar', 'review_targets', 'reviewed', 'monitor', 'note', 'resolve', 'dismiss', 'reopen',
];
export const isInsightAction = (v: unknown): v is InsightAction => typeof v === 'string' && (INSIGHT_ACTIONS as readonly string[]).includes(v);

/** Where an action takes the coach (a page of the client's), or null when it only changes the insight. */
export function actionHref(action: InsightAction, clientId: string): string | null {
  switch (action) {
    case 'message':
      return `/messages/${clientId}`;
    case 'send_form':
      return `/clients/${clientId}/forms`;
    case 'schedule_checkin':
      return `/clients/${clientId}/forms`;
    case 'open_calendar':
      return `/clients/${clientId}/training`;
    case 'review_targets':
      return `/clients/${clientId}/nutrition`;
    default:
      return null;
  }
}

const ACTION_VERB: Partial<Record<InsightAction, string>> = {
  message: 'Messaged',
  send_form: 'Opened Send form',
  schedule_checkin: 'Opened Schedule check-in',
  open_calendar: 'Opened the calendar',
  review_targets: 'Opened Review targets',
  reviewed: 'Marked reviewed',
  monitor: 'Set to Monitoring',
  note: 'Added a private note',
  resolve: 'Resolved',
  dismiss: 'Dismissed',
  reopen: 'Reopened',
};

export type InsightRow = {
  id: string;
  clientId: string;
  clientName: string;
  ruleKey: string;
  category: Category;
  status: InsightStatus;
  sufficiency: Sufficiency;
  periodStart: string;
  periodEnd: string;
  severity: number;
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  coachNote: string | null;
  dismissReason: string | null;
  actions: { action: string; at: string }[];
  lastSeenAt: string;
};

export type DraftRow = {
  id: string;
  clientId: string;
  clientName: string;
  weekStart: string;
  status: 'draft' | 'sent' | 'discarded';
  message: string;
  summary: Record<string, unknown>;
  editedAt: string | null;
  sentAt: string | null;
};

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const INSIGHT_COLUMNS =
  'id, client_id, rule_key, category, status, sufficiency, period_start, period_end, severity, title, summary, evidence, coach_note, dismiss_reason, actions, last_seen_at';
const DRAFT_COLUMNS = 'id, client_id, week_start, status, message, summary, edited_at, sent_at';

async function namesOf(supabase: Db, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase.from('profiles').select('id, first_name, last_name').in('id', unique);
  if (error) throw new Error(`Could not load client names: ${error.message}`);
  return new Map(data.map((p) => [p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Client']));
}

/** The workspace's insights, newest first, for all clients or one. RLS keeps them to the coach of the workspace. */
export async function loadInsights(supabase: Db, workspaceId: string, opts: { clientId?: string | null; limit?: number } = {}): Promise<InsightRow[]> {
  const q = supabase.from('client_insights').select(INSIGHT_COLUMNS).eq('workspace_id', workspaceId);
  const { data, error } = await (opts.clientId ? q.eq('client_id', opts.clientId) : q).order('last_seen_at', { ascending: false }).limit(opts.limit ?? 200);
  if (error) throw new Error(`Could not load insights: ${error.message}`);
  const names = await namesOf(supabase, data.map((r) => r.client_id));
  return data.flatMap((r) =>
    isCategory(r.category)
      ? [
          {
            id: r.id,
            clientId: r.client_id,
            clientName: names.get(r.client_id) ?? 'Client',
            ruleKey: r.rule_key,
            category: r.category,
            status: asStatus(r.status),
            sufficiency: asSufficiency(r.sufficiency),
            periodStart: r.period_start,
            periodEnd: r.period_end,
            severity: r.severity,
            title: r.title,
            summary: r.summary,
            evidence: asObject(r.evidence),
            coachNote: r.coach_note,
            dismissReason: r.dismiss_reason,
            actions: (Array.isArray(r.actions) ? r.actions : []).flatMap((a) => {
              const o = asObject(a);
              return typeof o.action === 'string' && typeof o.at === 'string' ? [{ action: o.action, at: o.at }] : [];
            }),
            lastSeenAt: r.last_seen_at,
          },
        ]
      : [],
  );
}

/** Weekly drafts waiting for the coach (status draft), newest week first; or one by id (any status). */
export async function loadDrafts(supabase: Db, workspaceId: string, opts: { clientId?: string | null; id?: string } = {}): Promise<DraftRow[]> {
  const q = supabase.from('client_weekly_drafts').select(DRAFT_COLUMNS).eq('workspace_id', workspaceId);
  const scoped = opts.id ? q.eq('id', opts.id) : opts.clientId ? q.eq('client_id', opts.clientId).eq('status', 'draft') : q.eq('status', 'draft');
  const { data, error } = await scoped.order('week_start', { ascending: false }).limit(100);
  if (error) throw new Error(`Could not load weekly drafts: ${error.message}`);
  const names = await namesOf(supabase, data.map((r) => r.client_id));
  return data.map((r) => ({
    id: r.id,
    clientId: r.client_id,
    clientName: names.get(r.client_id) ?? 'Client',
    weekStart: r.week_start,
    status: r.status === 'sent' || r.status === 'discarded' ? r.status : 'draft',
    message: r.message,
    summary: asObject(r.summary),
    editedAt: r.edited_at,
    sentAt: r.sent_at,
  }));
}

// ---- Formatting -----------------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
}

/** "8 Dec"; the input text when it is not a date. */
export function shortDate(iso: string): string {
  const p = parts(iso);
  return p ? `${p.d} ${MONTHS[p.m]}` : iso;
}

/** "8 to 14 Dec" (same month), "28 Nov to 4 Dec", or "8 Dec" for one day. */
export function periodText(start: string, end: string): string {
  const a = parts(start);
  const b = parts(end);
  if (!a || !b) return '';
  if (start === end) return shortDate(start);
  return a.m === b.m && a.y === b.y ? `${a.d} to ${b.d} ${MONTHS[b.m]}` : `${shortDate(start)} to ${shortDate(end)}`;
}

/** "Week of 8 to 14 Dec" for a Monday's draft. */
export function weekText(weekStart: string): string {
  const p = parts(weekStart);
  if (!p) return '';
  const end = new Date(Date.UTC(p.y, p.m, p.d + 6)).toISOString().slice(0, 10);
  return `Week of ${periodText(weekStart, end)}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pctOf = (share: unknown): string => {
  const n = num(share);
  return n === null ? 'Not logged' : `${Math.round(n * 100)}%`;
};
const group = (n: number, dp = 0) => n.toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const feelWord = (n: number | null): string => (n === null ? 'Not logged' : (feelFromScore(Math.round(n)) ?? 'Not logged'));

export type EvidenceLine = { label: string; value: string };
export type Evidence = {
  lines: EvidenceLine[];
  /** A small table when the evidence is a list of days or sessions. */
  table: { head: string[]; rows: string[][] } | null;
  /** K11: what this is compared with. */
  baseline: string;
  /** K12, only for the combined insight. */
  areas: string | null;
};

/**
 * The evidence of one insight as labelled lines (and a table where it is a list), from what the rule stored. A missing
 * value is "Not logged", never 0 (wording rules). Unknown or damaged evidence gives no lines rather than an error.
 */
export function evidenceView(ruleKey: string, raw: Record<string, unknown>): Evidence {
  const out: Evidence = { lines: [], table: null, baseline: '', areas: null };
  switch (ruleKey) {
    case 'weekday_misses': {
      const dates = Array.isArray(raw.dates) ? raw.dates.filter((d): d is string => typeof d === 'string') : [];
      const missed = num(raw.missed);
      if (missed !== null && dates.length > 0) out.lines.push({ label: 'Sessions, done / planned', value: `${dates.length - missed} of ${dates.length}` });
      const rate = num(raw.otherDaysRate);
      out.lines.push({ label: 'Other days, done', value: rate === null ? 'Not logged' : `${Math.round(rate * 100)}%` });
      if (dates.length > 0) out.lines.push({ label: 'Dates checked', value: dates.map(shortDate).join(', ') });
      out.baseline = 'Compared with their other scheduled days in the same weeks.';
      break;
    }
    case 'harder_same_load': {
      const sessions = Array.isArray(raw.sessions) ? raw.sessions.map(asObject) : [];
      out.table = {
        head: ['Day', 'Training volume', 'Felt'],
        rows: sessions.map((s) => [shortDate(typeof s.date === 'string' ? s.date : ''), num(s.volumeKg) === null ? 'Not logged' : `${group(num(s.volumeKg) as number)} kg`, feelWord(num(s.feel))]),
      };
      out.lines.push({ label: 'Their usual feel for this workout', value: feelWord(num(raw.medianFeel)) });
      out.baseline = 'Compared with their own usual feel for the same planned workout.';
      break;
    }
    case 'lower_output_intake': {
      const output = asObject(raw.output);
      const intake = asObject(raw.intake);
      out.lines.push({ label: 'Training volume, of their 4-week average', value: pctOf(output.share) });
      out.lines.push({ label: 'Avg logged calories, of day target', value: pctOf(intake.share) });
      const days = num(intake.loggedDays);
      out.lines.push({ label: 'Logged days', value: days === null ? 'Not logged' : String(days) });
      const sessions = num(output.baselineSessions);
      out.baseline = `Compared with their own baseline: previous 4 weeks${sessions === null ? '' : `, avg ${group(sessions, 1)} sessions a week`}.`;
      out.areas = 'Areas to check: Schedule, workload, appetite, motivation, tracking habits.';
      break;
    }
    case 'protein_under': {
      const under = num(raw.underDays);
      const logged = num(raw.loggedDays);
      out.lines.push({ label: 'Days under target', value: under === null || logged === null ? 'Not logged' : `${under} of ${logged} logged days` });
      const share = num(raw.sharePct);
      if (share !== null) out.lines.push({ label: 'Counted as under', value: `below ${share}% of the day target` });
      out.baseline = 'Compared with their own day target for protein.';
      break;
    }
    case 'logging_dropped': {
      const last = num(raw.lastWeekDays);
      out.lines.push({ label: 'Days logged, last 7 days', value: last === null ? 'Not logged' : `${last} of 7` });
      const earlier = Array.isArray(raw.earlierWeekDays) ? raw.earlierWeekDays.filter((n): n is number => typeof n === 'number') : [];
      if (earlier.length > 0) out.lines.push({ label: 'Days logged, 3 weeks before', value: earlier.map((n) => `${n} of 7`).join(', ') });
      out.baseline = 'Compared with their own logging in the 3 weeks before.';
      break;
    }
    case 'weight_vs_plan': {
      const weighIns = num(raw.weighIns);
      const actual = num(raw.actualKgPerWeek);
      if (actual === null) {
        out.lines.push({ label: 'Weight change', value: 'Not enough data' });
        out.lines.push({ label: 'Weigh-ins', value: weighIns === null ? 'Not logged' : String(weighIns) });
        const logged = num(raw.loggedDays);
        if (logged !== null) out.lines.push({ label: 'Logged days', value: String(logged) });
      } else {
        out.lines.push({ label: 'Moved, 7-day average', value: `${group(actual, 2)} kg a week` });
        const planned = num(raw.plannedKgPerWeek);
        if (planned !== null) out.lines.push({ label: 'Planned', value: `${group(planned, 2)} kg a week` });
        if (weighIns !== null) out.lines.push({ label: 'Weigh-ins', value: String(weighIns) });
      }
      out.baseline = 'Compared with the rate in their goal, over 3 weeks.';
      break;
    }
    case 'sleep_shift': {
      const recent = num(raw.recentAvg);
      const base = num(raw.baselineAvg);
      out.lines.push({ label: 'Avg sleep, last 7 days', value: recent === null ? 'Not logged' : `${group(recent, 1)} h` });
      out.lines.push({ label: 'Their usual, 28 days', value: base === null ? 'Not logged' : `${group(base, 1)} h` });
      out.baseline = 'Compared with their own 28-day average.';
      break;
    }
    case 'new_scan': {
      out.lines.push({ label: 'Scan date', value: typeof raw.scanDate === 'string' ? shortDate(raw.scanDate) : 'Not logged' });
      break;
    }
    case 'training_rest_suggestion': {
      const hard = Array.isArray(raw.hardPerWeek) ? raw.hardPerWeek.filter((n): n is number => typeof n === 'number') : [];
      if (hard.length > 0) out.lines.push({ label: 'Hard or Max sessions a week', value: hard.join(', ') });
      out.baseline = 'Compared with the number of Hard or Max sessions you set.';
      break;
    }
  }
  return out;
}

/** One line for the list: the category and the summary from the rule ("Attendance: ..."). */
export const listSummary = (r: Pick<InsightRow, 'category' | 'summary'>): string => `${CATEGORY_LABEL[r.category]}: ${r.summary}`;

/** What the coach did, newest last, in words ("Marked reviewed, 9 Dec"). */
export function actionLog(actions: InsightRow['actions']): string[] {
  return actions.flatMap((a) => {
    const verb = isInsightAction(a.action) ? ACTION_VERB[a.action] : undefined;
    return verb ? [`${verb}, ${shortDate(a.at.slice(0, 10))}`] : [];
  });
}

/** The insights that still need the coach's eye: open and not closed. Newest first is kept. */
export const openOnly = (rows: InsightRow[]): InsightRow[] => rows.filter((r) => !isClosed(r.status));

export function filterByCategory(rows: InsightRow[], category: Category | 'all'): InsightRow[] {
  return category === 'all' ? rows : rows.filter((r) => r.category === category);
}

/** How many are unread work: new, or back for a look. */
export const needsLook = (rows: InsightRow[]): number => rows.filter((r) => r.status === 'new' || r.status === 'needs_review').length;

// ---- Weekly draft summary (W4) ----------------------------------------------------------------------------------

export type SummaryTile = { label: string; value: string };

/** The W4 tiles from a stored WeeklySummary. Missing numbers read "Not logged"; weight without two weigh-ins reads "Not enough data". */
export function summaryTiles(s: Record<string, unknown>, units: Units): SummaryTile[] {
  const done = num(s.sessionsDone);
  const planned = num(s.sessionsPlanned);
  const sessions = done === null ? 'Not logged' : planned && planned > 0 ? `${done} of ${planned}` : String(done);
  const logged = num(s.daysLogged);
  const kcal = num(s.avgKcal);
  const kcalTarget = num(s.avgKcalTarget);
  const protein = num(s.avgProteinG);
  const proteinTarget = num(s.avgProteinTarget);
  const weight = num(s.weightChangeKg);
  const weighIns = num(s.weighIns) ?? 0;
  const sleep = num(s.avgSleepHours);
  const prs = num(s.prs);
  const open = num(s.openInsights);
  const ratio = (a: number | null, b: number | null, unit: string) =>
    a === null ? 'Not logged' : b === null ? `${group(a)} ${unit}` : `${group(a)} / ${group(b)} ${unit}`;
  return [
    { label: 'Sessions', value: sessions },
    { label: 'PRs', value: prs === null ? 'Not logged' : String(prs) },
    { label: 'Avg feel', value: feelWord(num(s.avgFeel)) },
    { label: 'Days logged', value: logged === null ? 'Not logged' : `${logged} of 7` },
    { label: 'Avg calories / target', value: ratio(kcal, kcalTarget, 'kcal') },
    { label: 'Avg protein / target', value: ratio(protein, proteinTarget, 'g') },
    {
      label: 'Weight change',
      value: weight === null ? `Not enough data (${weighIns} ${weighIns === 1 ? 'weigh-in' : 'weigh-ins'})` : `${weight > 0 ? '+' : ''}${formatWeight(weight, units)} (${weighIns} ${weighIns === 1 ? 'weigh-in' : 'weigh-ins'})`,
    },
    { label: 'Avg sleep', value: sleep === null ? 'Not logged' : `${group(sleep, 1)} h` },
    { label: 'Open insights', value: open === null ? 'Not logged' : String(open) },
  ];
}

/** Checks the coach's edited message before it goes: 1 to 2,000 characters (the database checks again). */
export const DRAFT_MESSAGE_MAX = 2000;
export const draftMessageIssue = (m: string): string | null => {
  const n = [...m.trim()].length;
  return n === 0 ? 'Write a message first.' : n > DRAFT_MESSAGE_MAX ? `Keep the message to ${DRAFT_MESSAGE_MAX.toLocaleString('en-US')} characters.` : null;
};

// ---- I1 rules on the Automations page ---------------------------------------------------------------------------

export type RuleField = { id: string; label: string; unit: string; min: number; max: number; default: number };
export type InsightRuleKey =
  | 'weekday_misses' | 'harder_same_load' | 'lower_output_intake' | 'protein_under' | 'logging_dropped' | 'weight_vs_plan'
  | 'sleep_shift' | 'new_scan' | 'training_rest_suggestion' | 'checkin_draft';
export type InsightRule = { key: InsightRuleKey; name: string; summary: string; fields: RuleField[] };

// Keys, numbers, bounds and defaults mirror private.automation_check_params / automation_defaults in
// 20261218100000_i1_insights.sql (a test reads the migration). All start OFF; the coach alone sees what they find.
export const INSIGHT_RULES: InsightRule[] = [
  {
    key: 'weekday_misses', name: 'Same-weekday sessions not done', summary: 'When most of a client’s recent sessions on one weekday were not done, add an Attendance insight.',
    fields: [
      { id: 'misses', label: 'Not done', unit: 'sessions', min: 3, max: 5, default: 4 },
      { id: 'window', label: 'Out of the last', unit: 'sessions', min: 4, max: 6, default: 5 },
    ],
  },
  {
    key: 'harder_same_load', name: 'Felt harder at the same load', summary: 'When a workout felt harder twice at the same load, add an Effort insight.',
    fields: [
      { id: 'steps', label: 'Harder by', unit: 'steps', min: 1, max: 3, default: 2 },
      { id: 'sessions', label: 'Over', unit: 'sessions', min: 2, max: 3, default: 2 },
    ],
  },
  {
    key: 'lower_output_intake', name: 'Lower output and lower logged intake', summary: 'When training and logged intake were both lower in the same week, add a Combined insight. It does not say why.',
    fields: [
      { id: 'output_pct', label: 'Training at or under', unit: '% of baseline', min: 50, max: 95, default: 80 },
      { id: 'intake_pct', label: 'Logged intake under', unit: '% of target', min: 50, max: 95, default: 85 },
      { id: 'logged_days', label: 'At least', unit: 'logged days', min: 3, max: 7, default: 4 },
    ],
  },
  {
    key: 'protein_under', name: 'Protein under target', summary: 'When protein is under target on several logged days, add a Nutrition insight.',
    fields: [
      { id: 'pct', label: 'Under', unit: '% of target', min: 50, max: 95, default: 80 },
      { id: 'days', label: 'On at least', unit: 'days', min: 3, max: 7, default: 4 },
    ],
  },
  { key: 'logging_dropped', name: 'Logging dropped', summary: 'When food logging falls well below the weeks before, add a Logging insight.', fields: [] },
  {
    key: 'weight_vs_plan', name: 'Weight vs plan', summary: 'When the 7-day average moves much less than the planned rate over 3 weeks, add a Progress insight.',
    fields: [{ id: 'share_pct', label: 'Moved under', unit: '% of plan', min: 10, max: 50, default: 25 }],
  },
  {
    key: 'sleep_shift', name: 'Sleep and harder sessions', summary: 'When sleep is lower and sessions feel harder in the same week, add a Recovery insight.',
    fields: [{ id: 'hours', label: 'Less sleep by', unit: 'hours', min: 1, max: 3, default: 1 }],
  },
  { key: 'new_scan', name: 'New scan', summary: 'When a new scan comes in, remind you to check targets in the calculator.', fields: [] },
  {
    key: 'training_rest_suggestion', name: 'Training / rest pattern', summary: 'When Hard or Max sessions pile up, suggest you consider the Training / rest pattern. Day targets stay as they are.',
    fields: [{ id: 'per_week', label: 'Hard or Max a week', unit: 'sessions', min: 2, max: 5, default: 3 }],
  },
  { key: 'checkin_draft', name: 'Weekly check-in draft', summary: 'Every Sunday evening, prepare a draft check-in for each client. Nothing is sent until you press Send.', fields: [] },
];

export const insightRuleOf = (key: string): InsightRule | undefined => INSIGHT_RULES.find((r) => r.key === key);

export type RuleParams = Record<string, number>;
export const defaultRuleParams = (r: InsightRule): RuleParams => Object.fromEntries(r.fields.map((f) => [f.id, f.default]));

/** Defaults filled in, or null for an unknown, fractional, out-of-range or non-number value. */
export function cleanRuleParams(key: string, raw: Record<string, unknown>): RuleParams | null {
  const rule = insightRuleOf(key);
  if (!rule) return null;
  const out = defaultRuleParams(rule);
  for (const [id, v] of Object.entries(raw)) {
    const f = rule.fields.find((x) => x.id === id);
    if (!f || typeof v !== 'number' || !Number.isInteger(v) || v < f.min || v > f.max) return null;
    out[id] = v;
  }
  return out;
}

export type RuleSetting = { key: InsightRuleKey; enabled: boolean; params: RuleParams; clientCard?: boolean };

// The two switches that put a card on the client's own screen (PR 7 mobile reads them with my_i1_card_switches()). Both
// start OFF. "training_day" is its own automation key; the protein card is protein_under's client_card setting, and it
// only shows while "Protein under target" is also on.
export const CLIENT_CARDS = [
  { id: 'training_day', name: 'Training day card', summary: 'Shows each client a Training day card on training days with their day’s target.' },
  { id: 'protein_ideas', name: 'Protein ideas card for the client', summary: 'Shows each client a Protein ideas card. Works only while Protein under target is on.' },
] as const;
export type ClientCardId = (typeof CLIENT_CARDS)[number]['id'];
export type ClientCardState = Record<ClientCardId, boolean>;

/** Both client cards for all clients. No row is OFF. */
export async function loadClientCards(supabase: Db, workspaceId: string): Promise<ClientCardState> {
  const { data, error } = await supabase.from('automation_settings').select('key, enabled, params').eq('workspace_id', workspaceId).is('client_id', null).in('key', ['training_day', 'protein_under']);
  if (error) throw new Error(`Could not load the client cards: ${error.message}`);
  const protein = data.find((r) => r.key === 'protein_under');
  return { training_day: data.find((r) => r.key === 'training_day')?.enabled ?? false, protein_ideas: asObject(protein?.params).client_card === true };
}

/** The workspace-wide (all clients) I1 settings. RLS: coach only. A rule with no row is off with its defaults. */
export async function loadInsightRules(supabase: Db, workspaceId: string): Promise<RuleSetting[]> {
  const { data, error } = await supabase.from('automation_settings').select('key, enabled, params').eq('workspace_id', workspaceId).is('client_id', null);
  if (error) throw new Error(`Could not load the insight rules: ${error.message}`);
  return INSIGHT_RULES.map((rule) => {
    const row = data.find((r) => r.key === rule.key);
    const stored = asObject(row?.params);
    const params = { ...defaultRuleParams(rule) };
    for (const f of rule.fields) if (typeof stored[f.id] === 'number') params[f.id] = stored[f.id] as number;
    return { key: rule.key, enabled: row?.enabled ?? false, params, ...(rule.key === 'protein_under' ? { clientCard: stored.client_card === true } : {}) };
  });
}

// ---- Bell ---------------------------------------------------------------------------------------------------------

/** The bell's line for a new insight. Facts only, never a cause. */
export const insightBellLine = (firstName: string, title: string): string => `${firstName || 'A client'}: ${title}`;
/** The bell's line for a weekly draft that is ready. Nothing has been sent. */
export const draftBellLine = (firstName: string): string => `Weekly check-in draft for ${firstName || 'a client'} is ready to review`;
export const insightHref = (id: string): string => `/insights?open=${id}`;
export const draftHref = (id: string): string => `/insights/drafts/${id}`;

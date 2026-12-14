import {
  CLIENT_TEXT,
  WORDING_BODY_MAX,
  WORDING_TITLE_MAX,
  findClientForbiddenTopic,
  findInsightBannedWord,
  type Database,
} from '@caltracker/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

// A1 PR 3 (coach web): the ready-made automations the coach can switch on. The keys, numbers and their bounds mirror
// private.automation_check_params / automation_defaults in 20261214700000_a1_automations.sql (a test reads the
// migration, so they cannot drift); the database stays the real check. All start OFF. The wording rules (banned words,
// topics a client message never touches) come from packages/shared; the database repeats them on save.

export { WORDING_BODY_MAX, WORDING_TITLE_MAX };

export type AutomationKey = 'checkin_reminder' | 'missed_session' | 'quiet_week' | 'rescan';

export type AutomationField =
  | { id: string; kind: 'number'; label: string; unit: string; min: number; max: number; default: number }
  | { id: string; kind: 'toggle'; label: string; default: boolean };

export type AutomationSpec = {
  key: AutomationKey;
  name: string;
  /** "When ... then ..." in plain words, shown under the name. */
  summary: string;
  fields: AutomationField[];
};

export const AUTOMATIONS: AutomationSpec[] = [
  {
    key: 'checkin_reminder',
    name: 'Check-in reminder',
    summary: 'When a check-in has not been sent back after a while, remind the client once. It cancels itself the moment they send it.',
    fields: [{ id: 'delay_hours', kind: 'number', label: 'Remind after', unit: 'hours', min: 12, max: 72, default: 24 }],
  },
  {
    key: 'missed_session',
    name: 'Missed session follow-up',
    summary: 'The morning after a scheduled workout was not done, show the client a card offering to move it.',
    fields: [{ id: 'push', kind: 'toggle', label: 'Also send a notification', default: false }],
  },
  {
    key: 'quiet_week',
    name: 'Quiet week check',
    summary: 'When a client has logged no workout and no food for a few days, send a friendly "anything we can help with?".',
    fields: [
      { id: 'days', kind: 'number', label: 'After', unit: 'days', min: 3, max: 14, default: 5 },
      { id: 'push', kind: 'toggle', label: 'Also send a notification', default: false },
    ],
  },
  {
    key: 'rescan',
    name: 'Re-scan reminder',
    summary: 'When a client’s last InBody scan is getting old, invite them to book a new one.',
    fields: [
      { id: 'weeks', kind: 'number', label: 'After', unit: 'weeks', min: 2, max: 12, default: 4 },
      { id: 'push', kind: 'toggle', label: 'Also send a notification', default: false },
    ],
  },
];

export const specOf = (key: string): AutomationSpec | undefined => AUTOMATIONS.find((a) => a.key === key);

export type AutomationParams = Record<string, number | boolean>;

export const defaultParams = (spec: AutomationSpec): AutomationParams => Object.fromEntries(spec.fields.map((f) => [f.id, f.default]));

/** The built-in client text for an automation (the same words the database sends when the coach has not edited them). */
export function builtInText(key: AutomationKey): { title: string; body: string } {
  const t = { checkin_reminder: CLIENT_TEXT.checkin_reminder, missed_session: CLIENT_TEXT.session_waiting, quiet_week: CLIENT_TEXT.quiet_week, rescan: CLIENT_TEXT.rescan }[key];
  return { title: t.title, body: t.body };
}

/** Defaults filled in, or null when a value is unknown, fractional, out of range or the wrong type. */
export function cleanParams(key: string, raw: Record<string, unknown>): AutomationParams | null {
  const spec = specOf(key);
  if (!spec) return null;
  const out = defaultParams(spec);
  for (const [id, v] of Object.entries(raw)) {
    const f = spec.fields.find((x) => x.id === id);
    if (!f) return null;
    if (f.kind === 'toggle') {
      if (typeof v !== 'boolean') return null;
      out[id] = v;
    } else {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < f.min || v > f.max) return null;
      out[id] = v;
    }
  }
  return out;
}

export type WordingIssue =
  | { issue: 'empty_title' | 'empty_body' | 'title_long' | 'body_long' }
  | { issue: 'banned' | 'topic'; word: string };

/** What is wrong with an edited message, or null when it is fine. The database makes the same checks on save. */
export function validateAutomationWording(w: { title: string; body: string }): WordingIssue | null {
  const title = w.title.trim();
  const body = w.body.trim();
  if (!title) return { issue: 'empty_title' };
  if (!body) return { issue: 'empty_body' };
  if ([...title].length > WORDING_TITLE_MAX) return { issue: 'title_long' };
  if ([...body].length > WORDING_BODY_MAX) return { issue: 'body_long' };
  const text = `${title} ${body}`;
  const banned = findInsightBannedWord(text);
  if (banned) return { issue: 'banned', word: banned };
  const topic = findClientForbiddenTopic(text);
  if (topic) return { issue: 'topic', word: topic };
  return null;
}

export function wordingIssueText(i: WordingIssue): string {
  switch (i.issue) {
    case 'empty_title':
      return 'Add a title.';
    case 'empty_body':
      return 'Add the text.';
    case 'title_long':
      return `Keep the title to ${WORDING_TITLE_MAX} characters.`;
    case 'body_long':
      return `Keep the text to ${WORDING_BODY_MAX} characters.`;
    case 'banned':
      return `Not saved: "${i.word}" is not allowed in messages. Try an invitation instead, like "Want to move it?"`;
    case 'topic':
      return `Client messages stay positive: please leave out "${i.word}".`;
  }
}

const REASON_TEXT: Record<string, string> = {
  paused: 'client is paused',
  not_client: 'no longer your client',
  quiet_hours: 'quiet hours (9 pm to 8 am)',
  cap: 'daily or weekly limit reached',
  no_template: 'the form was deleted',
  no_zone: 'their time zone is not set',
};

/** One history row's status in words. Never colour alone: every status has this label. */
export function historyLine(status: string, reason: string | null): string {
  switch (status) {
    case 'triggered':
      return 'Triggered';
    case 'done':
      return 'Sent';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return reason === 'submitted' ? 'Cancelled: they already sent it' : 'Cancelled';
    case 'skipped':
      return reason && REASON_TEXT[reason] ? `Not sent: ${REASON_TEXT[reason]}` : 'Not sent';
    default:
      return status;
  }
}

export const HISTORY_NAME: Record<string, string> = {
  checkin: 'Weekly check-in',
  checkin_reminder: 'Check-in reminder',
  missed_session: 'Missed session follow-up',
  quiet_week: 'Quiet week check',
  rescan: 'Re-scan reminder',
};

/** "Mon 21 Dec, 9:00 am" in the client's zone; empty when the schedule is off. */
export function nextRunText(nextRunAt: string | null, zone: string | null): string {
  if (!nextRunAt) return '';
  const d = new Date(nextRunAt);
  if (Number.isNaN(d.getTime())) return '';
  const tz = zone ?? undefined;
  try {
    const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(d);
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(d).toLowerCase();
    return `${day.replace(',', '')}, ${time}`;
  } catch {
    return '';
  }
}

const knownZone = (z: string | null | undefined): z is string => {
  if (!z || z === 'UTC') return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: z });
    return true;
  } catch {
    return false;
  }
};

/** The zone a check-in runs in, like client_zone(): the client's, else a workspace owner's, else staff's. 'UTC' = unset. */
export function pickClientZone(client: string | null, owners: (string | null)[], staff: (string | null)[]): string | null {
  return [client, ...owners, ...staff].find(knownZone) ?? null;
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** Quarter-hour times the schedule allows: 8:00 to 20:45 (the database refuses anything else). */
export const CHECKIN_TIMES: string[] = Array.from({ length: 52 }, (_, i) => {
  const m = 8 * 60 + i * 15;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
});

export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

type Db = SupabaseClient<Database>;

export type SettingRow = { clientId: string | null; key: AutomationKey; enabled: boolean; params: AutomationParams; wording: { title: string; body: string } | null };

const asParams = (v: unknown): AutomationParams => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AutomationParams) : {});
const asWording = (v: unknown): { title: string; body: string } | null => {
  const w = v as { title?: unknown; body?: unknown } | null;
  return w && typeof w.title === 'string' && typeof w.body === 'string' ? { title: w.title, body: w.body } : null;
};

/** The workspace's rows (client_id null = all clients) and, with `clientId`, that client's own rows. RLS: coach only. */
export async function loadAutomationSettings(supabase: Db, workspaceId: string, clientId: string | null): Promise<SettingRow[]> {
  const q = supabase.from('automation_settings').select('client_id, key, enabled, params, wording').eq('workspace_id', workspaceId);
  const { data, error } = await (clientId ? q.or(`client_id.is.null,client_id.eq.${clientId}`) : q.is('client_id', null));
  if (error) throw new Error(`Could not load automations: ${error.message}`);
  return data.flatMap((r) => (specOf(r.key) ? [{ clientId: r.client_id, key: r.key as AutomationKey, enabled: r.enabled, params: asParams(r.params), wording: asWording(r.wording) }] : []));
}

export type RunRow = { id: string; key: string; status: string; reason: string | null; title: string | null; createdAt: string; clientId: string };

export async function loadAutomationRuns(supabase: Db, workspaceId: string, clientId: string | null, limit = 30): Promise<RunRow[]> {
  const q = supabase.from('automation_runs').select('id, client_id, key, status, reason, title, created_at').eq('workspace_id', workspaceId);
  const { data, error } = await (clientId ? q.eq('client_id', clientId) : q).order('created_at', { ascending: false }).limit(limit);
  if (error) throw new Error(`Could not load automation history: ${error.message}`);
  return data.map((r) => ({ id: r.id, key: r.key, status: r.status, reason: r.reason, title: r.title, createdAt: r.created_at, clientId: r.client_id }));
}

export type ScheduleRow = { templateId: string | null; weekday: number; time: string; everyWeeks: number; enabled: boolean; nextRunAt: string | null };

export async function loadCheckinSchedule(supabase: Db, workspaceId: string, clientId: string): Promise<ScheduleRow | null> {
  const { data, error } = await supabase
    .from('checkin_schedules')
    .select('template_id, weekday, local_time, every_weeks, enabled, next_run_at')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the check-in schedule: ${error.message}`);
  return data ? { templateId: data.template_id, weekday: data.weekday, time: data.local_time.slice(0, 5), everyWeeks: data.every_weeks, enabled: data.enabled, nextRunAt: data.next_run_at } : null;
}

import { formatMetricValue, metricDefinition } from './catalogue';
import type { MetricRef } from './catalogue';
import { localDateOf } from '../dates/dates';
import { formatPlainDayInYear, nearDayWord } from '../dates/format';
import type { Units } from '../units/units';

/** What a coach_notifications row says (migration 20261202130300_coach_notifications.sql). */
export type CoachNotificationKind = 'metric_logged' | 'metric_changed';

/**
 * One bell line: "Maya logged Hips 38.2 in" or "Maya changed Hips to 38.4 in". `value` is in stored units (cm, kg, %,
 * own label) and shows in the viewer's units.
 */
export function coachNotificationLine(
  n: { kind: CoachNotificationKind; clientFirstName: string; metric: MetricRef; value: number },
  units: Units,
): string {
  const who = n.clientFirstName.trim() || 'A client';
  const label = metricDefinition(n.metric).label;
  const value = formatMetricValue(n.metric, n.value, units);
  return n.kind === 'metric_changed' ? `${who} changed ${label} to ${value}` : `${who} logged ${label} ${value}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * When a notification came in: "Just now" (under a minute), "5m ago", "2h ago" (under a day), "Yesterday" (the
 * previous calendar day in `timeZone`), else that day ("Fri 27 Nov", with the year when it isn't this year). An
 * invalid time gives "". `timeZone` defaults to the viewer's own; pass the viewer's zone on a server.
 */
export function notificationWhen(createdAt: string, now: Date, timeZone?: string): string {
  const at = Date.parse(createdAt);
  if (Number.isNaN(at)) return '';
  const ms = Math.max(0, now.getTime() - at);
  if (ms < MINUTE) return 'Just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`;
  const day = localDateOf(createdAt, timeZone);
  const today = localDateOf(now, timeZone);
  const near = nearDayWord(day, today);
  if (near === 'yesterday') return 'Yesterday';
  // A day or more ago yet still today only on a day the clocks go back.
  if (near === 'today') return `${Math.floor(ms / HOUR)}h ago`;
  return formatPlainDayInYear(day, today);
}

/** The clients with at least one unread notification (for the "New value" mark on the Clients list). */
export function unreadClientIds(rows: readonly { client_id: string; read_at: string | null }[]): Set<string> {
  return new Set(rows.filter((r) => r.read_at === null).map((r) => r.client_id));
}

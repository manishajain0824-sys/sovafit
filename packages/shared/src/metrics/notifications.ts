import { formatMetricValue, metricDefinition } from './catalogue';
import type { MetricRef } from './catalogue';
import { localDateOf } from '../dates/dates';
import { formatPlainDayInYear } from '../dates/format';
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
 * When a notification came in, by time passed: "Just now" (under a minute), "5m ago", "2h ago" (under a day),
 * "Yesterday" (under two days), else the day it fell on in the viewer's time zone ("Fri 27 Nov", with the year when
 * it isn't this year).
 */
export function notificationWhen(createdAt: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(createdAt));
  if (ms < MINUTE) return 'Just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`;
  if (ms < 2 * DAY) return 'Yesterday';
  return formatPlainDayInYear(localDateOf(createdAt), localDateOf(now));
}

/** The clients with at least one unread notification (for the "New value" mark on the Clients list). */
export function unreadClientIds(rows: readonly { client_id: string; read_at: string | null }[]): Set<string> {
  return new Set(rows.filter((r) => r.read_at === null).map((r) => r.client_id));
}

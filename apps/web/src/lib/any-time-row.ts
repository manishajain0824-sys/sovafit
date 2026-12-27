import { anyTimeStatus, anyTimeStatusText, formatNearDay, formatPlainDayMonth, localDateOf, nextPlannedDay } from '@caltracker/shared';
import type { IsoDate } from '@caltracker/shared';
import { formatShortDay } from '@/components/calendar/format';
import type { AnyTimeEntry } from './any-time-data';

/** A row of the "Without a day" box: its second line and what the buttons need. The words are the drawing's (24 Dec 2026). */
export function anyTimeRow(entry: AnyTimeEntry, today: IsoDate, timeZone?: string): { meta: string; also: string | null; live: boolean; times: number } {
  const status = anyTimeStatus(entry.id, entry.sessions);
  const exercises = `${entry.exercises} ${entry.exercises === 1 ? 'exercise' : 'exercises'}`;
  let state: string;
  if (status.kind === 'in_progress') {
    const going = entry.sessions.find((s) => s.id === status.logId);
    state = going ? `Started ${clock(going.startedAt, timeZone)} ${formatNearDay(localDateOf(going.startedAt, timeZone), today)}` : 'In progress';
  } else if (status.kind === 'done') {
    // The shared status text, without its tick: the drawing's row has none.
    state = (anyTimeStatusText(status, today, timeZone) ?? '').replace(/^✓\s*/, '');
  } else {
    state = `Shared ${formatPlainDayMonth(localDateOf(entry.createdAt, timeZone))} · Not started`;
  }
  const also = nextPlannedDay(entry.id, entry.planned, entry.copyLogs, today);
  return {
    meta: `${exercises} · ${state}`,
    also: also ? `Also planned for ${formatShortDay(also)}` : null,
    live: status.kind === 'in_progress', times: status.kind === 'not_started' ? 0 : status.times,
  };
}

/** "9:20": the hour and minute in the time zone, 24-hour, no leading zero ("0:02" just after midnight, never ":02"). */
function clock(instant: string, timeZone?: string): string {
  const text = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) }).format(new Date(instant));
  return text.replace(/^0(?=\d)/, '');
}

import { isCalendarView, type CalendarView } from '@caltracker/shared';

/** Cookie holding "<coach id>:<view>": the coach's last picked calendar view, read by the server on first render. */
export const CALENDAR_VIEW_COOKIE = 'caltracker-calendar-view';
/** Cookie holding "<coach id>:open|closed": whether the coach last left the phone's compact client calendar open. */
export const CALENDAR_OPEN_COOKIE = 'caltracker-calendar-open';

/** The part after "<coach id>:" when the cookie belongs to this coach, else null. */
function coachValue(value: string | undefined, coachId: string): string | null {
  if (!value) return null;
  const at = value.lastIndexOf(':');
  if (at < 0 || value.slice(0, at) !== coachId) return null;
  return value.slice(at + 1);
}

/** The view in the cookie when it was picked by this coach, else null (another coach on this browser, or garbage). */
export function viewFromCookie(value: string | undefined, coachId: string): CalendarView | null {
  const view = coachValue(value, coachId);
  return isCalendarView(view) ? view : null;
}

/** Whether this coach left the phone calendar open (true) or closed (false); null when not known. */
export function openFromCookie(value: string | undefined, coachId: string): boolean | null {
  const v = coachValue(value, coachId);
  return v === 'open' ? true : v === 'closed' ? false : null;
}

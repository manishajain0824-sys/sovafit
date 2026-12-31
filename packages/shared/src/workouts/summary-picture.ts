import { localDateOf } from '../dates/dates';
import { formatPlainDayMonthFirst } from '../dates/format';
import { formatLogDuration } from '../logs/format';
import { logDurationS, withoutUntouchedAdded } from '../logs/summary';
import type { WorkoutLogDoc } from '../logs/schema';
import { logSetCount } from './set-count';

/**
 * The line under the workout's name on the saved summary picture: "Tue, Dec 29 · 18 of 25 sets · 50 min". The picture
 * leaves out the screen's "skipped" count. The day is the one it was finished, in the phone's time zone.
 */
export function summaryPictureLine(log: WorkoutLogDoc, timeZone?: string): string {
  const { done, total } = logSetCount(withoutUntouchedAdded(log));
  return [
    formatPlainDayMonthFirst(localDateOf(log.finishedAt ?? log.startedAt, timeZone)),
    // No count for an AMRAP-only workout (an AMRAP is not a set), as on the screen.
    total.min > 0 ? `${done} of ${total.min} ${total.min === 1 ? 'set' : 'sets'}` : null,
    formatLogDuration(logDurationS(log)),
  ]
    .filter(Boolean)
    .join(' · ');
}

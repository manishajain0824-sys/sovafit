'use client';

import { formatDayDate } from '@caltracker/shared';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

const trim = (text: string, short: boolean) => (short ? text.replace(new RegExp(` ${new Date().getFullYear()}$`), '') : text);
// "4 Nov 2025" → "4\u00a0Nov 2025": a narrow column can put the year on a line of its own, never split "4 Nov".
const glue = (text: string, wrapYear: boolean) => (wrapYear ? text.replace(' ', '\u00a0') : text);

/**
 * A timestamp as a date in the viewer's own time zone ("4 Nov 2026"). The server (UTC, on Workers) renders a first
 * guess and the browser re-renders it right after hydration, so a coach in Los Angeles at 9 pm doesn't see tomorrow's
 * date. formatDayDate prints the same text on Node and Safari ("Sep", never "Sept").
 */
export function LocalDate({
  iso,
  short = false,
  wrapYear = false,
}: {
  iso: string;
  /** Leave out this year's year ("4 Nov"). */
  short?: boolean;
  /** In a narrow column the year may go under the day and month (which always stay together). */
  wrapYear?: boolean;
}) {
  const text = useSyncExternalStore(
    subscribe,
    () => glue(trim(formatDayDate(iso), short), wrapYear),
    () => glue(trim(formatDayDate(iso, 'UTC'), short), wrapYear),
  );
  return <time dateTime={iso}>{text}</time>;
}

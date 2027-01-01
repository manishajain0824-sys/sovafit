import { formatDateTime, formatTimeOfDay } from '@caltracker/shared';

// Sova's "uses left" words (drawing limits-v1, 31 Dec 2026; "uses" because one question can take more than one). The count comes from the assistant-proxy; the numbers
// and the limits live in the database. Days are UTC days; the reset is shown in the coach's own time zone.

export type SovaQuota = {
  limit: number;
  left: number;
  /** The limit that stops the next question: the coach's own, their workspace's or everyone's day, or everyone's month. */
  reached: 'coach_day' | 'workspace_day' | 'global_day' | 'global_month' | null;
  resetsAt: string;
};

/** At this many left, the line gets stronger. */
export const LOW_AT = 10;

/** The proxy's count, or null when there is none (an older proxy, or the database could not say). */
export function readQuota(raw: unknown): SovaQuota | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const q = raw as Record<string, unknown>;
  if (typeof q.limit !== 'number' || typeof q.left !== 'number' || typeof q.resetsAt !== 'string' || Number.isNaN(Date.parse(q.resetsAt))) return null;
  const reached = q.reached;
  if (reached !== null && reached !== 'coach_day' && reached !== 'workspace_day' && reached !== 'global_day' && reached !== 'global_month') return null;
  return { limit: q.limit, left: q.left, reached, resetsAt: q.resetsAt };
}

export const quotaExpired = (q: SovaQuota | null, now: number) => q !== null && now >= Date.parse(q.resetsAt);

/** The line above the box while uses are left. */
export function limitLine(q: SovaQuota | null, now: number): { text: string; strong: boolean } | null {
  if (!q || q.reached || quotaExpired(q, now)) return null;
  if (q.left > LOW_AT) return { text: `${q.left} of ${q.limit} uses left today`, strong: false };
  return { text: `${q.left} use${q.left === 1 ? '' : 's'} left today`, strong: true };
}

export type SovaStop = { line: string; placeholder: string; chips: string; lead: string; rest: string; more?: string };

function wait(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.round(min / 60)} h`;
}

/** Everything said while a limit is reached, or null when Sova can be asked. */
export function limitStop(q: SovaQuota | null, now: number, timeZone?: string): SovaStop | null {
  if (!q?.reached || quotaExpired(q, now)) return null;
  if (q.reached === 'global_month') {
    // Not drawn in limits-v1: the everyone limit's words, with the day it ends.
    const on = formatDateTime(q.resetsAt, timeZone);
    return {
      line: `Sova’s monthly limit reached. Back ${on}.`,
      placeholder: `Try again ${on}`,
      chips: `These are off until ${on}: no uses left.`,
      lead: 'Sova has reached this month’s limit for all coaches.',
      rest: `You did nothing wrong, and it’s back ${on}. Everything else in Sovafit works as normal.`,
    };
  }
  const at = formatTimeOfDay(q.resetsAt, timeZone);
  const tail = `at ${at}, in ${wait(Date.parse(q.resetsAt) - now)}.`;
  const chips = `These are off until ${at}: no uses left.`;
  if (q.reached === 'workspace_day') {
    return {
      line: `Team limit reached. Back ${tail}`,
      placeholder: `More uses at ${at}`,
      chips,
      lead: 'Your team has no uses left today.',
      rest: `This isn’t only your own count. Sova is back at ${at}.`,
    };
  }
  if (q.reached === 'global_day') {
    return {
      line: `Sova’s daily limit reached. Back ${tail}`,
      placeholder: `Try again at ${at}`,
      chips,
      lead: 'Sova has reached today’s limit for all coaches.',
      rest: `You did nothing wrong, and it’s back at ${at}. Everything else in Sovafit works as normal.`,
    };
  }
  return {
    line: `No uses left. More ${tail}`,
    placeholder: `More uses at ${at}`,
    chips,
    lead: `That’s all ${q.limit} uses for today.`,
    rest: `You get ${q.limit} more at ${at}.`,
    more: 'Your chats are still here, and any card waiting for Confirm still works.',
  };
}

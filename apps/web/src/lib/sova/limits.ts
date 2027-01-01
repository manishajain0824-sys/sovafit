import { formatTimeOfDay } from '@caltracker/shared';

// Sova's "uses left" words (drawing limits-v1, 31 Dec 2026; "uses" because one question can take more than one). The count comes from the assistant-proxy; the numbers
// and the limits live in the database. Days are UTC days; the reset is shown in the coach's own time zone.

export type SovaQuota = {
  limit: number;
  left: number;
  /** The limit that stops the next question: the coach's own, their workspace's or everyone's day; or Sova is paused. */
  reached: 'coach_day' | 'workspace_day' | 'global_day' | 'paused' | null;
  /** Null only when paused: nobody is told when that ends. */
  resetsAt: string | null;
};

/** At this many left, the line gets stronger. */
export const LOW_AT = 10;

/** The proxy's count, or null when there is none (an older proxy, or the database could not say). */
export function readQuota(raw: unknown): SovaQuota | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const q = raw as Record<string, unknown>;
  if (typeof q.limit !== 'number' || typeof q.left !== 'number') return null;
  if (q.reached === 'paused') return { limit: q.limit, left: q.left, reached: 'paused', resetsAt: null };
  if (typeof q.resetsAt !== 'string' || Number.isNaN(Date.parse(q.resetsAt))) return null;
  const reached = q.reached;
  if (reached !== null && reached !== 'coach_day' && reached !== 'workspace_day' && reached !== 'global_day') return null;
  return { limit: q.limit, left: q.left, reached, resetsAt: q.resetsAt };
}

export const quotaExpired = (q: SovaQuota | null, now: number) => q !== null && q.resetsAt !== null && now >= Date.parse(q.resetsAt);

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

/** All a coach reads at the money stop. */
export const UNAVAILABLE = 'Sova can’t answer that right now. Please try again later.';

/** Everything said while a limit is reached, or null when Sova can be asked. */
export function limitStop(q: SovaQuota | null, now: number, timeZone?: string): SovaStop | null {
  if (!q?.reached || quotaExpired(q, now)) return null;
  if (q.reached === 'paused' || q.resetsAt === null) {
    // The money stop is never explained to a coach: no limit, no date (product owner, 31 Dec 2026).
    return { line: UNAVAILABLE, placeholder: 'Try again later', chips: UNAVAILABLE, lead: 'Sova can’t answer that right now.', rest: 'Please try again later.' };
  }
  const at = formatTimeOfDay(q.resetsAt, timeZone);
  const tail = `at ${at}, in ${wait(Date.parse(q.resetsAt) - now)}.`;
  const chips = `The other three are off until ${at}: no uses left.`;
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

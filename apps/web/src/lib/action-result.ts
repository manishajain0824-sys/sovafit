import { billingRefusal, isRateLimited, isServerFailureCode, type ErrorCode } from '@caltracker/shared';
import { reportServerError } from '@/lib/analytics/server';

/** What a server action returns when it refuses or fails: only a code, never free text (it can hold user data). */
export type ActionFailure = { ok: false; code: ErrorCode };

/**
 * Builds a failure. `where` names the action (e.g. `action:assign.assignProgram`). A server failure (`server_error`
 * or a `*_failed` code) is also reported to PostHog, so it shows next to the click that caused it; a refusal of what
 * the coach entered (`field_required`, `request_invalid` …) is not. Only the code and `where` are sent, never the
 * error itself, and reporting never throws or delays the answer.
 */
export function fail(code: ErrorCode, where: string): ActionFailure {
  try {
    if (isServerFailureCode(code)) reportServerError({ code, where });
  } catch {
    // Reporting is best effort.
  }
  return { ok: false, code };
}

/**
 * `fail(code)` for a database error, except the per-user rate limit (PT429 / P0429 / rate_limited on messages, community
 * posts, comments and reports), which becomes `rate_limited` ("You're going a bit fast…"), and the billing refusals
 * (PT429 client_limit / client_paused / active_choice_wait, billing step 4), which keep their own codes.
 */
export function failFor(
  error: { code?: string | null; message?: string | null; hint?: string | null } | null,
  code: ErrorCode,
  where: string,
): ActionFailure {
  const billing = billingRefusal(error);
  if (billing) return fail(billing, where);
  return fail(isRateLimited(error) ? 'rate_limited' : code, where);
}

/** The server's answer inside a supabase-js function error. */
export type FunctionAnswer = { status: number; body: unknown };

type AnswerLike = { status: number; json: () => Promise<unknown> };

/**
 * Whether a function error's `context` is an answer from the server (a dropped connection leaves the fetch error there).
 * Told by its shape, never by `instanceof Response`: on the phone Expo's fetch answers with a class of its own that is not
 * the global Response, so that check is always false there, while it is true in the unit tests.
 */
export function isAnswer(context: unknown): context is AnswerLike {
  if (typeof context !== 'object' || context === null) return false;
  const x = context as { status?: unknown; json?: unknown };
  return typeof x.status === 'number' && typeof x.json === 'function';
}

/** The status and JSON body behind a failed `functions.invoke` (body null when it isn't JSON); null when no answer came. */
export async function functionAnswer(error: unknown): Promise<FunctionAnswer | null> {
  const context = (error as { context?: unknown } | null | undefined)?.context;
  if (!isAnswer(context)) return null;
  const body: unknown = await context.json().catch(() => null);
  return { status: context.status, body };
}

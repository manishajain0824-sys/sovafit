// The assistant's on switch: a list of workspace ids held only in a function secret (never in the repo). A missing,
// empty or malformed value, or anything that isn't a plain list of UUIDs (no wildcard), is off for everyone. The
// caller's workspaces come from the database with the caller's own token, never from the request.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * In production the list may hold two workspaces at most (the pilot coaches): a longer list is off for everyone, so a
 * mistyped or widened secret can't switch Sova on for many coaches at once.
 */
export function parseAssistantWorkspaces(raw: string | undefined, { production = false }: { production?: boolean } = {}): ReadonlySet<string> {
  const ids = (raw ?? '').split(',').map((s) => s.trim().toLowerCase());
  if (ids.length === 0 || ids.some((id) => !UUID.test(id))) return new Set();
  const set = new Set(ids);
  if (production && set.size > 2) return new Set();
  return set;
}

/** On for this caller when one of their own coach workspaces is on the list. */
export function assistantOnFor(allowed: ReadonlySet<string>, callerCoachWorkspaces: readonly string[]): boolean {
  return callerCoachWorkspaces.some((ws) => allowed.has(ws.toLowerCase()));
}

/** The caller's own coach workspace that is on the list (the one the website scopes every read and send to), or null. */
// Sorted: the database gives no order, and a coach in two allowed workspaces must get the same one every time.
export function assistantWorkspaceFor(allowed: ReadonlySet<string>, callerCoachWorkspaces: readonly string[]): string | null {
  return callerCoachWorkspaces.map((ws) => ws.toLowerCase()).sort().find((ws) => allowed.has(ws)) ?? null;
}

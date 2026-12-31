// The assistant's on switch: a list of workspace ids held only in a function secret (never in the repo). A missing,
// empty or malformed value, or anything that isn't a plain list of UUIDs (no wildcard), is off for everyone. The
// caller's workspaces come from the database with the caller's own token, never from the request.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseAssistantWorkspaces(raw: string | undefined): ReadonlySet<string> {
  const ids = (raw ?? '').split(',').map((s) => s.trim().toLowerCase());
  if (ids.length === 0 || ids.some((id) => !UUID.test(id))) return new Set();
  return new Set(ids);
}

/** On for this caller when one of their own coach workspaces is on the list. */
export function assistantOnFor(allowed: ReadonlySet<string>, callerCoachWorkspaces: readonly string[]): boolean {
  return callerCoachWorkspaces.some((ws) => allowed.has(ws.toLowerCase()));
}

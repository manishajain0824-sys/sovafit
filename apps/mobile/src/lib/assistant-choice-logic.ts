// "My coach's AI assistant may read my data" (drawing switch-v2): when Profile shows the switch and when Today shows
// the one-time notice. Pure; reading and saving live in assistant-choice.ts. The database decides what is allowed.

export type AssistantChoice = { workspaceId: string; allowed: boolean; /** They answered (kept it on, or turned it off). */ decided: boolean };
/** Whether Sova is on for this client's coach, as the server last said. */
export type AssistantReach = { workspaceId: string; on: boolean; at: number };

/** How long the server's last "on for your coach?" answer is good for. */
export const REACH_FRESH_MS = 60 * 60 * 1000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** The choice in the client's own workspace; null when there is none (no coach, or the answer is not understood). */
export function choiceIn(rows: unknown, workspaceId: string): AssistantChoice | null {
  const row: unknown = Array.isArray(rows) ? rows.find((r) => isRecord(r) && r.workspace_id === workspaceId) : null;
  return isRecord(row) && typeof row.allowed === 'boolean' && typeof row.decided === 'boolean' ? { workspaceId, allowed: row.allowed, decided: row.decided } : null;
}

/** The phone's copy of the last answer, for this workspace only. */
export function parseReach(raw: string | null, workspaceId: string): AssistantReach | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) && v.workspaceId === workspaceId && typeof v.on === 'boolean' && typeof v.at === 'number' ? { workspaceId, on: v.on, at: v.at } : null;
  } catch {
    return null;
  }
}

export const reachFresh = (reach: AssistantReach | null, now: number): boolean => reach !== null && now >= reach.at && now - reach.at < REACH_FRESH_MS;

/** The switch shows once the client has answered (so it can always be changed back), or while their coach has Sova. */
export const switchShown = (choice: AssistantChoice | null, reach: boolean | null): boolean => choice !== null && (choice.decided || reach === true);

/** The notice: only when the server says Sova is on for the coach, this client hasn't answered and hasn't seen it. */
export const noticeDue = (choice: AssistantChoice | null, reach: boolean | null, seen: boolean): boolean => !seen && choice !== null && !choice.decided && reach === true;

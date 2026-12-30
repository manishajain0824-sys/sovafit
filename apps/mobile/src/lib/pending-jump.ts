// "Open the chat at this message", from Search or Media to the chat screen underneath them. The chat takes it when it
// shows again (its focus), so nothing travels in the address and a stale ask can't come back with Back.
const pending = new Map<string, string>();

export const coachJumpKey = 'coach';
export const groupJumpKey = (groupId: string): string => `group:${groupId}`;

export function requestJump(key: string, messageId: string): void {
  pending.set(key, messageId);
}

/** The message asked for, once; null when there is none. */
export function takeJump(key: string): string | null {
  const id = pending.get(key) ?? null;
  pending.delete(key);
  return id;
}

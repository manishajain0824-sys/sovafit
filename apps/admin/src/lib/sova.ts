/** The Coaches page's Sova switch (design spec, section 2 item 20). The database enforces the same rules. */

export const sovaKey = (workspaceId: string, coachId: string) => `${workspaceId}:${coachId}`;

export function sovaOnKeys(rows: ReadonlyArray<{ workspace_id: string; coach_id: string }>): Set<string> {
  return new Set(rows.map((r) => sovaKey(r.workspace_id, r.coach_id)));
}

/** "Sova on for N": coaches (once each) among the rows shown. */
export function sovaCoachCount(coaches: ReadonlyArray<{ workspace_id: string; user_id: string }>, on: ReadonlySet<string>): number {
  return new Set(coaches.filter((c) => on.has(sovaKey(c.workspace_id, c.user_id))).map((c) => c.user_id)).size;
}

/** Greyed: until clients can turn Sova off, only test accounts can be turned on. Turning off is always allowed. */
export function sovaBlocked({ on, isTest, switchLive }: { on: boolean; isTest: boolean; switchLive: boolean }): boolean {
  return !on && !switchLive && !isTest;
}

export function sovaWords(coachName: string | null) {
  const name = coachName?.trim() || null;
  const full = name ?? 'this coach';
  const first = name?.split(/\s+/)[0] ?? null;
  return {
    onTitle: `Turn Sova on for ${full}?`,
    onBody: [
      `${first ?? 'This coach'} can ask Sova about their clients. To answer, client data is sent to Anthropic (in the United States).`,
      'Clients who turned Sova off stay off.',
    ],
    offTitle: `Turn Sova off for ${full}?`,
    offBody: `The owl button disappears from ${first ? `${first}’s` : 'this coach’s'} account and Sova stops reading their clients’ data. Nothing is deleted.`,
    blockedLine: `Turn it on for ${full} once the off switch is live in the app.`,
    doneOn: `Sova is on for ${full}.`,
    doneOff: `Sova is off for ${full}.`,
  };
}

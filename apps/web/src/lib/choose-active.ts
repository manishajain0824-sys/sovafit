// "Choose who stays active" (coach billing step 4, mockups §7): pure helpers for the page, unit-tested.

/** lastActiveAt: the latest workout activity, meal or message (billing_client_activity, the order the database uses). */
export type ChooseClient = { id: string; name: string; lastActiveAt: string | null; joinedAt: string; paused: boolean };

/** Most recent activity first (none last), then the earliest joined: the order the database keeps people active in. */
export function byRecentActivity(clients: readonly ChooseClient[]): ChooseClient[] {
  return [...clients].sort((a, b) => {
    const la = a.lastActiveAt ? Date.parse(a.lastActiveAt) : -Infinity;
    const lb = b.lastActiveAt ? Date.parse(b.lastActiveAt) : -Infinity;
    if (la !== lb) return lb - la;
    return Date.parse(a.joinedAt) - Date.parse(b.joinedAt) || a.id.localeCompare(b.id);
  });
}

/** What starts ticked: whoever is active now, in that order, up to `max`; if nobody is, the most recently active. */
export function initialChoice(sorted: readonly ChooseClient[], max: number): string[] {
  const active = sorted.filter((c) => !c.paused);
  const pool = active.length > 0 ? active : sorted;
  return pool.slice(0, Math.max(0, max)).map((c) => c.id);
}

/** Ticks or unticks one client, never past `max` (a tick at the limit is ignored). */
export function toggleChoice(chosen: readonly string[], id: string, max: number): string[] {
  if (chosen.includes(id)) return chosen.filter((x) => x !== id);
  if (chosen.length >= max) return [...chosen];
  return [...chosen, id];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Last active today" / "yesterday" / "27 Nov" / "No activity yet", by UTC calendar day. */
export function lastActiveLabel(iso: string | null, now: number): string {
  if (!iso) return 'No activity yet';
  const day = (t: number) => Math.floor(t / DAY_MS);
  const diff = day(now) - day(Date.parse(iso));
  if (diff <= 0) return 'Last active today';
  if (diff === 1) return 'Last active yesterday';
  return `Last active ${shortDate.format(new Date(iso))}`;
}

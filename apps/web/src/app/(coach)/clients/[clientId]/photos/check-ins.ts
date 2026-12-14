export const PHOTO_ANGLES = ['front', 'side', 'back'] as const;
export type PhotoAngle = (typeof PHOTO_ANGLES)[number];

/** One progress_photos row, as far as the page needs it: no storage paths (the server finds those from the id). */
export type PhotoRow = { id: string; angle: string; takenOn: string };
/** One check-in day: the photo id for each angle taken that day. */
export type CheckIn = { date: string; photos: Partial<Record<PhotoAngle, string>> };

const isAngle = (a: string): a is PhotoAngle => (PHOTO_ANGLES as readonly string[]).includes(a);

/** Groups rows into check-in days, oldest first. Rows with an unknown angle are left out. */
export function groupCheckIns(rows: PhotoRow[]): CheckIn[] {
  const byDate = new Map<string, CheckIn>();
  for (const r of rows) {
    if (!isAngle(r.angle)) continue;
    const day = byDate.get(r.takenOn) ?? { date: r.takenOn, photos: {} };
    day.photos[r.angle] = r.id;
    byDate.set(r.takenOn, day);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The first pick: the oldest and the newest check-in ("before" and "now"). With one check-in both are that day. */
export function defaultPair(checkIns: CheckIn[]): { before: string; after: string } | null {
  const first = checkIns[0];
  const last = checkIns[checkIns.length - 1];
  return first && last ? { before: first.date, after: last.date } : null;
}

/** The photo ids to sign for two picked days (at most six, no repeats). */
export function idsForPair(checkIns: CheckIn[], before: string, after: string): string[] {
  const ids = new Set<string>();
  for (const d of new Set([before, after])) {
    const day = checkIns.find((c) => c.date === d);
    for (const a of PHOTO_ANGLES) {
      const id = day?.photos[a];
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

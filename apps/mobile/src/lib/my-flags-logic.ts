import { FLAG_SIDES, FLAG_TYPES, isBodyRegionId, openFlagsNewestFirst, type MyFlag, type HoldFlag,
} from '@caltracker/shared';

/** A row as my_client_flags returns it (supabase/migrations/20261124002000_client_flags_client_access.sql). */
export type MyFlagRow = {
  id: string;
  region: string | null;
  side: string;
  type: string;
  since: string;
  client_note: string | null;
  status: string;
  resolved_on: string | null;
  created_at: string;
  added_by_me: boolean | null;
  added_by_name: string | null;
};

/**
 * The rows as the weight hold reads them: nothing that might hold is dropped. A body part this version does not know is
 * marked, and an unknown type or status counts as an open injury.
 */
export function holdFlagsFromRows(rows: readonly MyFlagRow[]): HoldFlag[] {
  return rows.map((r) => ({
    region: isBodyRegionId(r.region) ? r.region : null,
    ...(r.region !== null && !isBodyRegionId(r.region) ? { unknownRegion: true } : {}),
    side: (FLAG_SIDES as readonly string[]).includes(r.side) ? (r.side as HoldFlag['side']) : 'both',
    type: (FLAG_TYPES as readonly string[]).includes(r.type) ? (r.type as HoldFlag['type']) : 'injury',
    status: r.status === 'resolved' ? 'resolved' : 'open',
    note: '',
  }));
}

/**
 * A row as the app uses it, or null for one it can't show (a region, side or type from a newer catalogue): unknown
 * values are skipped, never a crash. The server never sends the coach's note, so `note` is always empty.
 */
export function rowToMyFlag(r: MyFlagRow): MyFlag | null {
  if (!isBodyRegionId(r.region)) return null;
  if (!(FLAG_SIDES as readonly string[]).includes(r.side) || !(FLAG_TYPES as readonly string[]).includes(r.type)) return null;
  if (r.status !== 'open' && r.status !== 'resolved') return null;
  return {
    id: r.id,
    region: r.region,
    side: r.side as MyFlag['side'],
    type: r.type as MyFlag['type'],
    since: r.since,
    note: '',
    clientNote: r.client_note ?? '',
    status: r.status,
    resolvedOn: r.resolved_on,
    createdAt: r.created_at,
    addedByMe: r.added_by_me === true,
    addedByName: r.added_by_name,
  };
}

/** The You tab card: up to three open flags as chips (newest first) and how many more are open. */
export function youCardChips(flags: readonly MyFlag[], max = 3): { shown: MyFlag[]; more: number } {
  const open = openFlagsNewestFirst(flags);
  return { shown: open.slice(0, max), more: Math.max(0, open.length - max) };
}

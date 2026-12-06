import type { IsoDate } from '../dates/dates';
import { FLAG_TYPE_LABELS, flagPlace, flagSidesFor, validateFlag, type ClientFlag, type FlagCheck, type FlagInput, type FlagSide } from './flags';
import type { BodyRegionId } from './muscles';

/**
 * Flags as the client sees them (the iPhone app's You tab › Injuries & limitations). The client reads every flag on a
 * body part (theirs and the coach's) but never the coach's own note: the server sends `clientNote`, the words the
 * client wrote, and leaves `note` empty. The client adds, edits, heals and deletes only the ones they added.
 */
export type MyFlag = ClientFlag & {
  /** What the client wrote ("Anything Luca should know?"). The coach reads it too. */
  clientNote: string;
  /** The client added it, so they may change, heal or delete it. */
  addedByMe: boolean;
  /** The first name of whoever added it, when it was someone else (the coach). */
  addedByName: string | null;
};

/** The sides as the client reads them. */
export const MY_FLAG_SIDE_LABELS: Record<FlagSide, string> = { L: 'Left', R: 'Right', both: 'Both', centre: 'Middle' };

/** The sides a client picks from for a body part: Left / Right / Both, plus Middle on a midline one; abs only Middle. */
export function myFlagSides(region: BodyRegionId): readonly FlagSide[] {
  return flagSidesFor(region);
}

/** "Right knee · Pain", "Lower back · Limitation". */
export function flagTitle(flag: Pick<ClientFlag, 'region' | 'side' | 'type'>): string {
  return `${flagPlace(flag)} · ${FLAG_TYPE_LABELS[flag.type]}`;
}

/** "added by you", "added by Luca" (the coach's first name when the server has no name for the author). */
export function flagAddedBy(flag: Pick<MyFlag, 'addedByMe' | 'addedByName'>, coachFirstName: string | null): string {
  if (flag.addedByMe) return 'added by you';
  return `added by ${flag.addedByName ?? coachFirstName ?? 'your coach'}`;
}

/** A client's flag before it is saved: as validateFlag, but always on a body part (no General flags from the app). */
export function validateMyFlag(input: FlagInput, today: IsoDate): FlagCheck {
  if (input.region === null || input.region === '') return { ok: false, field: 'region', error: 'Pick where it is.' };
  return validateFlag(input, today);
}

/** What the client last did to a flag, for the coach's notice. */
export type FlagChange = 'added' | 'updated' | 'healed';

/** The coach's notice: "Vera added: Right knee · Pain". */
export function flagChangeNotice(clientFirstName: string, flag: Pick<ClientFlag, 'region' | 'side' | 'type'>, change: FlagChange): string {
  const verb = change === 'healed' ? 'marked healed' : change;
  return `${clientFirstName} ${verb}: ${flagTitle(flag)}`;
}

/**
 * The open flag already on a tapped spot (region, and the side tapped), the client's own first: a tap there opens it
 * instead of adding a second one. A Both or Middle flag covers either side; a tap with no side matches any.
 */
export function openFlagAt<T extends Pick<MyFlag, 'region' | 'side' | 'status' | 'addedByMe'>>(flags: readonly T[], region: BodyRegionId, tapped: 'L' | 'R' | 'none'): T | null {
  const here = flags.filter(
    (f) => f.status === 'open' && f.region === region && (tapped === 'none' || f.side === tapped || f.side === 'both' || f.side === 'centre'),
  );
  return here.find((f) => f.addedByMe) ?? here[0] ?? null;
}

/** What saving a new flag should do, given the client's open flags. */
export type MyFlagSavePlan =
  /** Nothing like it yet: add it (the coach is told once, "added"). */
  | { kind: 'create' }
  /** The client's own open flag on the same spot, same type, with new words or date: change that one instead. */
  | { kind: 'update'; id: string }
  /** Already there as it is (or the coach's): save nothing, so the coach gets no second notice. */
  | { kind: 'same'; flag: MyFlag };

/**
 * A new flag that matches an open one (same body part, side and type), e.g. the intake answered again or the same knee
 * tapped twice, never makes a second flag. With nothing new to say it saves nothing; with a new note or date it
 * updates the client's own flag (one flag, and save_my_client_flag keeps an unseen "added" as "added").
 */
export function planMyFlagSave(
  flags: readonly MyFlag[],
  input: { region: BodyRegionId; side: FlagSide; type: MyFlag['type']; since: IsoDate; note: string },
): MyFlagSavePlan {
  const same = flags.filter((f) => f.status === 'open' && f.region === input.region && f.side === input.side && f.type === input.type);
  const match = same.find((f) => f.addedByMe) ?? same[0];
  if (!match) return { kind: 'create' };
  if (!match.addedByMe) return { kind: 'same', flag: match };
  const note = input.note.trim();
  const changed = (note !== '' && note !== match.clientNote.trim()) || input.since < match.since;
  return changed ? { kind: 'update', id: match.id } : { kind: 'same', flag: match };
}

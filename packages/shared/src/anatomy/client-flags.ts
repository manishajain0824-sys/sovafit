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

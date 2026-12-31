// The food chosen on Add food, handed to its detail screen (route params carry only small strings, not a food).
import type { CommunityHoldReason, LoggableFood } from '@caltracker/shared';

let picked: LoggableFood | null = null;

export const setPickedFood = (food: LoggableFood | null): void => {
  picked = food;
};
export const getPickedFood = (): LoggableFood | null => picked;

// Set by the scanner while the scanned food is being kept in Saved > Foods (true once it is); the detail screen, which
// opens at once, shows a quiet line when it is. Read once.
let scannedNote: Promise<boolean> | null = null;
export const setScannedNote = (kept: Promise<boolean>): void => {
  scannedNote = kept;
};
export const takeScannedNote = (): Promise<boolean> | null => {
  const kept = scannedNote;
  scannedNote = null;
  return kept;
};

// Set by Create a food after a new food is saved; Add food shows where it went, once.
let createdNote: string | null = null;
export const setCreatedNote = (name: string | null): void => {
  createdNote = name;
};
export const takeCreatedNote = (): string | null => {
  const n = createdNote;
  createdNote = null;
  return n;
};

// Set by Create a food after a food was saved with "Share with everyone" on; the Saved screen shows it. `waiting`: why the
// Sovafit team looks first, or null when the food is shared.
export type SharedSave = { food: LoggableFood; waiting: CommunityHoldReason[] | null };
let sharedSave: SharedSave | null = null;
export const setSharedSave = (s: SharedSave): void => {
  sharedSave = s;
};
export const getSharedSave = (): SharedSave | null => sharedSave;

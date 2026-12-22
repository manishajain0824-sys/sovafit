// The food chosen on Add food, handed to its detail screen (route params carry only small strings, not a food).
import type { LoggableFood } from '@caltracker/shared';

let picked: LoggableFood | null = null;

export const setPickedFood = (food: LoggableFood | null): void => {
  picked = food;
};
export const getPickedFood = (): LoggableFood | null => picked;

// Set by the scanner when the scanned food was kept in Saved > Foods; the detail screen shows a quiet line once.
let scannedNote = false;
export const setScannedNote = (on: boolean): void => {
  scannedNote = on;
};
export const takeScannedNote = (): boolean => {
  const on = scannedNote;
  scannedNote = false;
  return on;
};

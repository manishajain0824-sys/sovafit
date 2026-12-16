import { formatPlainDay } from '../dates/format';
import type { IsoDate } from '../dates/dates';
import { copyName } from './duplicate';

/**
 * Names for saving a client's calendar workout to the Library ("Save to Library" in its ⋯ menu). Pure.
 */

/** How names compare in the Library: case, outer spaces and runs of spaces don't count ("Monday  upper" = "Monday Upper"). */
export function libraryNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
}

/** True when `name` is already used by one of `names` (see libraryNameKey). */
export function libraryNameTaken(name: string, names: Iterable<string>): boolean {
  const key = libraryNameKey(name);
  for (const n of names) if (libraryNameKey(n) === key) return true;
  return false;
}

/**
 * The name offered when a workout's own name is taken: "<name> (<client first name>, <day>)", like a program day's
 * copy ("<name> (Week 1, Day 3)"), shortened to fit 100 characters. "Monday Upper (Vera, Fri 20 Nov)".
 */
export function clientCopyName(name: string, firstName: string, date: IsoDate): string {
  const who = firstName.trim();
  return copyName(name, 100, ` (${who ? `${who}, ` : ''}${formatPlainDay(date)})`);
}

/**
 * The name offered when saving what a client did (a done workout's "Save as done to Library") clashes:
 * "Monday Upper (Vera, Mon 7 Dec, as done)", shortened to fit 100 characters.
 */
export function loggedCopyName(name: string, firstName: string, date: IsoDate): string {
  const who = firstName.trim();
  return copyName(name, 100, ` (${who ? `${who}, ` : ''}${formatPlainDay(date)}, as done)`);
}

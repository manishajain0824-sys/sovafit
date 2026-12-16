import { z } from 'zod';
import type { IsoDate } from '../dates/dates';

// Date of birth (age gate, 8 Dec 2026): Sovafit is for adults 18 and over. Stored as profiles.date_of_birth (a date),
// which the database also checks (private.check_date_of_birth). Never sent to analytics.

export const ADULT_AGE = 18;
/** The earliest year accepted, the same as the database check. */
export const BIRTH_YEAR_MIN = 1900;
/** The calm message shown to someone under 18, on every sign-up path. */
export const UNDER_18_MESSAGE = 'Sovafit is for adults 18 and over.';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function realDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Whole years from `dob` to `on` (both ISO dates). A 29 February birthday counts on 1 March in other years. */
export function ageOn(dob: IsoDate, on: IsoDate): number {
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = on.split('-').map(Number) as [number, number, number];
  const hadBirthday = tm > bm || (tm === bm && td >= bd);
  return ty - by - (hadBirthday ? 0 : 1);
}

export const isAdultOn = (dob: IsoDate, on: IsoDate): boolean => ageOn(dob, on) >= ADULT_AGE;

export type BirthDateParts = { day: string; month: string; year: string };
export type BirthDateResult = { ok: true; date: IsoDate } | { ok: false; reason: 'missing' | 'invalid' | 'under_18' };

/** Day, month and year as typed (DD MM YYYY boxes) → an adult's ISO date, or why not. */
export function birthDateFromParts(parts: BirthDateParts, today: IsoDate): BirthDateResult {
  const day = parts.day.trim();
  const month = parts.month.trim();
  const year = parts.year.trim();
  if (!day && !month && !year) return { ok: false, reason: 'missing' };
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return { ok: false, reason: 'invalid' };
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return checkBirthDate(date, today);
}

/** An ISO date string → an adult's date of birth, or why not. */
export function checkBirthDate(date: string, today: IsoDate): BirthDateResult {
  const m = ISO.exec(date);
  if (!m) return { ok: false, reason: 'invalid' };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!realDate(y, mo, d) || y < BIRTH_YEAR_MIN || date > today) return { ok: false, reason: 'invalid' };
  if (!isAdultOn(date, today)) return { ok: false, reason: 'under_18' };
  return { ok: true, date };
}

/** An ISO date of birth of someone 18 or over on `today` (the server's check of what an app sends). */
export const AdultDateOfBirth = (today: IsoDate) =>
  z.string().refine((s) => checkBirthDate(s, today).ok, 'Enter a date of birth of someone 18 or over.');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "7 Mar 1990". */
export function formatBirthDate(dob: IsoDate): string {
  const [y, m, d] = dob.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** An ISO date as DD / MM / YYYY boxes, to edit a saved date. */
export function birthDateParts(dob: IsoDate | null): BirthDateParts {
  if (!dob) return { day: '', month: '', year: '' };
  const [y, m, d] = dob.split('-');
  return { day: String(Number(d)), month: String(Number(m)), year: y ?? '' };
}

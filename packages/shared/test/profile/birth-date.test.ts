import { describe, expect, it } from 'vitest';
import {
  ADULT_AGE,
  AdultDateOfBirth,
  ageOn,
  birthDateFromParts,
  formatBirthDate,
  isAdultOn,
} from '../../src/profile/birth-date';

describe('ageOn', () => {
  it('counts whole years, turning a year older on the birthday', () => {
    expect(ageOn('1990-03-12', '2026-03-11')).toBe(35);
    expect(ageOn('1990-03-12', '2026-03-12')).toBe(36);
    expect(ageOn('1990-03-12', '2026-12-08')).toBe(36);
  });
  it('a 29 February birthday turns a year older on 1 March in other years', () => {
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
    expect(ageOn('2008-02-29', '2028-02-29')).toBe(20);
  });
});

describe('isAdultOn', () => {
  it('is true from the 18th birthday on', () => {
    expect(ADULT_AGE).toBe(18);
    expect(isAdultOn('2008-12-09', '2026-12-08')).toBe(false);
    expect(isAdultOn('2008-12-08', '2026-12-08')).toBe(true);
  });
});

describe('birthDateFromParts', () => {
  const today = '2026-12-08';
  it('builds the ISO date from day, month and year', () => {
    expect(birthDateFromParts({ day: '7', month: '3', year: '1990' }, today)).toEqual({ ok: true, date: '1990-03-07' });
    expect(birthDateFromParts({ day: ' 07 ', month: '03', year: '1990' }, today)).toEqual({ ok: true, date: '1990-03-07' });
  });
  it('says what is missing or wrong', () => {
    expect(birthDateFromParts({ day: '', month: '', year: '' }, today)).toEqual({ ok: false, reason: 'missing' });
    expect(birthDateFromParts({ day: '31', month: '2', year: '1990' }, today)).toEqual({ ok: false, reason: 'invalid' });
    expect(birthDateFromParts({ day: '1', month: '13', year: '1990' }, today)).toEqual({ ok: false, reason: 'invalid' });
    expect(birthDateFromParts({ day: '1', month: '1', year: '90' }, today)).toEqual({ ok: false, reason: 'invalid' });
    expect(birthDateFromParts({ day: '1', month: '1', year: '1899' }, today)).toEqual({ ok: false, reason: 'invalid' });
    expect(birthDateFromParts({ day: '1', month: '1', year: '2027' }, today)).toEqual({ ok: false, reason: 'invalid' });
  });
  it('refuses anyone under 18', () => {
    expect(birthDateFromParts({ day: '9', month: '12', year: '2008' }, today)).toEqual({ ok: false, reason: 'under_18' });
    expect(birthDateFromParts({ day: '8', month: '12', year: '2008' }, today)).toEqual({ ok: true, date: '2008-12-08' });
  });
});

describe('AdultDateOfBirth', () => {
  it('accepts an adult ISO date and refuses the rest', () => {
    const today = '2026-12-08';
    expect(AdultDateOfBirth(today).safeParse('1990-03-07').success).toBe(true);
    expect(AdultDateOfBirth(today).safeParse('2010-01-01').success).toBe(false);
    expect(AdultDateOfBirth(today).safeParse('1990-02-31').success).toBe(false);
    expect(AdultDateOfBirth(today).safeParse('1890-01-01').success).toBe(false);
    expect(AdultDateOfBirth(today).safeParse('07/03/1990').success).toBe(false);
  });
});

describe('formatBirthDate', () => {
  it('reads as a day, short month and year', () => {
    expect(formatBirthDate('1990-03-07')).toBe('7 Mar 1990');
  });
});

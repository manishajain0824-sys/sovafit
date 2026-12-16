import { describe, expect, it } from 'vitest';
import { INBODY_STALE_DAYS, formatScanNumber, inbodyRoster, rosterChange, rosterView } from '../../src/body/roster';

const scan = (clientId: string, measuredOn: string, values: Record<string, number>, createdAt = `${measuredOn}T09:00:00Z`) => ({ clientId, measuredOn, createdAt, values });
const today = '2026-12-08';
const clients = [
  { id: 'a', firstName: 'Client', lastName: 'A' },
  { id: 'b', firstName: 'Client', lastName: 'B' },
  { id: 'c', firstName: 'Client', lastName: 'C' },
];

describe('inbodyRoster', () => {
  const scans = [
    scan('a', '2026-12-03', { weight_kg: 82.7, body_fat_pct: 18.9, smm_kg: 38.1, visceral_fat: 6 }),
    scan('a', '2026-11-05', { weight_kg: 82.4, body_fat_pct: 20, smm_kg: 37.6, visceral_fat: 7 }),
    scan('a', '2026-10-01', { weight_kg: 83, body_fat_pct: 21 }),
    scan('b', '2026-09-02', { weight_kg: 72, body_fat_pct: 22.1 }),
  ];
  const rows = inbodyRoster(clients, scans, today);

  it('gives every client a row, with or without scans', () => {
    expect(rows.map((r) => r.clientId).sort()).toEqual(['a', 'b', 'c']);
    const c = rows.find((r) => r.clientId === 'c')!;
    expect(c).toMatchObject({ latestOn: null, firstOn: null, scanCount: 0, stale: false, latest: {}, previous: {} });
  });

  it('keeps the latest scan, the one before it per measure, and the count', () => {
    const a = rows.find((r) => r.clientId === 'a')!;
    expect(a).toMatchObject({ name: 'Client A', latestOn: '2026-12-03', firstOn: '2026-10-01', scanCount: 3, stale: false });
    expect(a.latest).toEqual({ weight_kg: 82.7, body_fat_pct: 18.9, smm_kg: 38.1, visceral_fat: 6 });
    expect(a.previous).toEqual({ weight_kg: 82.4, body_fat_pct: 20, smm_kg: 37.6, visceral_fat: 7 });
  });

  it('only compares a measure the latest scan has', () => {
    const rows2 = inbodyRoster(clients, [scan('a', '2026-12-03', { weight_kg: 80 }), scan('a', '2026-11-01', { weight_kg: 81, body_fat_pct: 20 })], today);
    const a = rows2.find((r) => r.clientId === 'a')!;
    expect(a.latest).toEqual({ weight_kg: 80 });
    expect(a.previous).toEqual({ weight_kg: 81 });
  });

  it('takes the scan entered last when a day has two, in any input order', () => {
    const rows2 = inbodyRoster(clients, [scan('a', '2026-12-03', { weight_kg: 80 }, '2026-12-03T08:00:00Z'), scan('a', '2026-12-03', { weight_kg: 79 }, '2026-12-03T10:00:00Z')], today);
    expect(rows2.find((r) => r.clientId === 'a')!.latest.weight_kg).toBe(79);
  });

  it(`marks a client whose latest scan is ${INBODY_STALE_DAYS}+ days old`, () => {
    expect(rows.find((r) => r.clientId === 'b')!.stale).toBe(true);
    const edge = inbodyRoster(clients, [scan('a', '2026-10-09', { weight_kg: 80 }), scan('b', '2026-10-10', { weight_kg: 80 })], today);
    expect(edge.find((r) => r.clientId === 'a')!.stale).toBe(true);
    expect(edge.find((r) => r.clientId === 'b')!.stale).toBe(false);
  });

  it('ignores scans of people who are not current clients', () => {
    expect(inbodyRoster(clients, [scan('gone', '2026-12-01', { weight_kg: 80 })], today).every((r) => r.scanCount === 0)).toBe(true);
  });
});

describe('rosterChange', () => {
  it('is green when body fat goes down and muscle goes up, red the other way', () => {
    expect(rosterChange('body_fat_pct', 18.9, 20, 'kg')).toEqual({ text: '−1.1', tone: 'good' });
    expect(rosterChange('body_fat_pct', 20.4, 20, 'kg')).toEqual({ text: '+0.4', tone: 'bad' });
    expect(rosterChange('smm_kg', 38.1, 37.6, 'kg')).toEqual({ text: '+0.5', tone: 'good' });
    expect(rosterChange('smm_kg', 37.1, 37.6, 'kg')).toEqual({ text: '−0.5', tone: 'bad' });
    expect(rosterChange('visceral_fat', 6, 7, 'kg')).toEqual({ text: '−1', tone: 'good' });
  });

  it('keeps weight neutral either way', () => {
    expect(rosterChange('weight_kg', 80, 81, 'kg').tone).toBe('neutral');
    expect(rosterChange('weight_kg', 82, 81, 'kg').tone).toBe('neutral');
  });

  it('shows mass in the coach’s units, from the numbers as shown', () => {
    // 82.7 kg = 182.3 lb, 82.4 kg = 181.7 lb: +0.6 lb.
    expect(rosterChange('weight_kg', 82.7, 82.4, 'lb')).toEqual({ text: '+0.6', tone: 'neutral' });
    expect(rosterChange('smm_kg', 38.1, 37.6, 'lb')).toEqual({ text: '+1.1', tone: 'good' });
  });

  it('says ±0.0 with no change, in neither colour (whole-number measures ±0)', () => {
    expect(rosterChange('body_fat_pct', 20, 20, 'kg')).toEqual({ text: '±0.0', tone: 'neutral' });
    expect(rosterChange('visceral_fat', 6, 6, 'kg')).toEqual({ text: '±0', tone: 'neutral' });
  });

  it('always keeps one decimal on decimal measures', () => {
    expect(rosterChange('weight_kg', 82, 80, 'kg').text).toBe('+2.0');
    expect(rosterChange('body_fat_pct', 19, 20, 'kg').text).toBe('−1.0');
  });

  it('compares the other scan measures without a colour', () => {
    expect(rosterChange('lbm_kg', 60, 59, 'kg')).toEqual({ text: '+1.0', tone: 'neutral' });
  });
});

describe('formatScanNumber', () => {
  it('keeps one decimal on mass, body fat and BMI, whole numbers for visceral fat and BMR', () => {
    expect(formatScanNumber('weight_kg', 76.2, 'kg')).toBe('76.2');
    expect(formatScanNumber('weight_kg', 168 * 0.45359237, 'lb')).toBe('168.0');
    expect(formatScanNumber('body_fat_pct', 12, 'kg')).toBe('12.0%');
    expect(formatScanNumber('bmi', 22, 'kg')).toBe('22.0');
    expect(formatScanNumber('visceral_fat', 6, 'kg')).toBe('6');
    expect(formatScanNumber('bmr_kcal', 1583.4, 'kg')).toBe('1583');
  });

  it('adds the coach’s unit to mass when asked', () => {
    expect(formatScanNumber('smm_kg', 30, 'lb', { unit: true })).toBe('66.1 lb');
    expect(formatScanNumber('body_fat_pct', 12, 'lb', { unit: true })).toBe('12.0%');
  });
});

describe('rosterView', () => {
  const rows = inbodyRoster(
    [...clients, { id: 'd', firstName: 'Dana', lastName: 'Zed' }],
    [
      scan('a', '2026-12-03', { weight_kg: 80 }),
      scan('b', '2026-09-02', { weight_kg: 80 }),
      scan('c', '2026-08-01', { weight_kg: 80 }),
      scan('d', '2026-11-20', { weight_kg: 80 }),
    ],
    today,
  );
  const ids = (r: { clientId: string }[]) => r.map((x) => x.clientId);

  it('sorts by latest scan by default, clients without one last', () => {
    const withNone = inbodyRoster([...clients, { id: 'e', firstName: 'Ann', lastName: 'Ay' }], [scan('a', '2026-12-03', { weight_kg: 80 }), scan('b', '2026-11-01', { weight_kg: 80 })], today);
    expect(ids(rosterView(withNone, { query: '', staleOnly: false, sort: 'latest' }))).toEqual(['a', 'b', 'e', 'c']);
  });

  it('sorts oldest scan first, or by name', () => {
    expect(ids(rosterView(rows, { query: '', staleOnly: false, sort: 'oldest' }))).toEqual(['c', 'b', 'd', 'a']);
    expect(ids(rosterView(rows, { query: '', staleOnly: false, sort: 'name' }))).toEqual(['a', 'b', 'c', 'd']);
  });

  it(`filters to "no scan in ${INBODY_STALE_DAYS}+ days"`, () => {
    expect(ids(rosterView(rows, { query: '', staleOnly: true, sort: 'latest' }))).toEqual(['b', 'c']);
  });

  it('searches by name', () => {
    expect(ids(rosterView(rows, { query: 'dana', staleOnly: false, sort: 'latest' }))).toEqual(['d']);
    expect(ids(rosterView(rows, { query: 'zed', staleOnly: true, sort: 'latest' }))).toEqual([]);
  });
});

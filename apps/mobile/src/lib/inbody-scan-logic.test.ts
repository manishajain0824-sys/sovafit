import { describe, expect, it } from 'vitest';
import { scanFields, type ClientTask } from '@caltracker/shared';
import { fieldLabelParts, latestScan, scanAddedBy, scanSections, scanTaskFor } from './inbody-scan-logic';
import { EMPTY_TICKS } from './tasks-logic';

const TODAY = '2026-12-05';
const task = (over: Partial<ClientTask>): ClientTask => ({
  id: 't',
  clientId: 'me',
  title: 'InBody scan',
  note: '',
  dueOn: '2026-12-01',
  repeat: 'none',
  kind: 'inbody_scan',
  createdBy: 'luca',
  createdAt: '2026-11-10T10:00:00Z',
  completions: [],
  ...over,
});

describe('scanTaskFor', () => {
  it('an open InBody scan task is completed by the scan (a one-off: no occurrence)', () => {
    expect(scanTaskFor(task({}), EMPTY_TICKS, TODAY)).toEqual({ id: 't', occurredOn: null });
  });
  it('a weekly one completes its current occurrence', () => {
    expect(scanTaskFor(task({ repeat: 'weekly', dueOn: '2026-11-28' }), EMPTY_TICKS, TODAY)).toEqual({ id: 't', occurredOn: '2026-12-05' });
  });
  it('a done task, or a to-do that is not about a scan, gets nothing', () => {
    expect(scanTaskFor(task({ completions: [{ occurredOn: null, completedAt: '2026-12-02T08:00:00Z', completedBy: 'me' }] }), EMPTY_TICKS, TODAY)).toBeNull();
    expect(scanTaskFor(task({ kind: 'general', title: 'Walk 8,000 steps' }), EMPTY_TICKS, TODAY)).toBeNull();
  });
  it('an older to-do titled "InBody Scan" leads to the form too', () => {
    expect(scanTaskFor(task({ kind: 'general', title: 'InBody Scan' }), EMPTY_TICKS, TODAY)).toEqual({ id: 't', occurredOn: null });
  });
});

describe('the form', () => {
  it('splits segmental lean from the main fields and the unit from each label', () => {
    const { main, segmental } = scanSections(scanFields([], 'lb'));
    expect(main.map((f) => f.key)).toContain('visceral_fat');
    expect(segmental.map((f) => f.key)).toEqual(['seg_lean_ra_kg', 'seg_lean_la_kg', 'seg_lean_trunk_kg', 'seg_lean_rl_kg', 'seg_lean_ll_kg']);
    expect(fieldLabelParts('Skeletal muscle mass (lb)')).toEqual({ name: 'Skeletal muscle mass', unit: 'lb' });
    expect(fieldLabelParts('BMI')).toEqual({ name: 'BMI', unit: '' });
  });
});

describe('latest InBody scan on Metrics', () => {
  const scan = (source: 'coach' | 'client', values: Record<string, number>, attachmentPath: string | null = null) => ({
    id: `${source}-${Object.keys(values).join()}`, measuredOn: TODAY, createdAt: `${TODAY}T08:00:00Z`, source, attachmentPath, values,
  });
  it('is the newest scan whoever added it; a weigh-in alone is not a scan', () => {
    const mine = scan('client', { weight_kg: 80, body_fat_pct: 20 });
    expect(latestScan([scan('client', { weight_kg: 79 }), mine, scan('coach', { body_fat_pct: 21 })])).toBe(mine);
    expect(latestScan([scan('client', { weight_kg: 79 })])).toBeNull();
    expect(latestScan([scan('coach', { weight_kg: 80 }, 'a/b/c.pdf')])?.source).toBe('coach');
  });
  it('says who added it', () => {
    expect(scanAddedBy({ source: 'client' }, 'Luca')).toBe('added by you');
    expect(scanAddedBy({ source: 'coach' }, 'Luca')).toBe('added by Luca');
    expect(scanAddedBy({ source: 'coach' }, null)).toBe('added by your coach');
  });
});

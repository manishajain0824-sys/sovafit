import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({}) }));

import { readAllVersionFacts, readVersionFacts } from './report-versions';

const T = (hhmm: string) => `2026-12-24T${hhmm}:00.000Z`;
const report = { id: 'r1', createdAt: T('17:35'), messageId: 'm1', body: 'reported' };
const edited = { editedAt: T('17:40'), deletedAt: null };
const db = (result: unknown) => ({ rpc: vi.fn().mockResolvedValue(result) }) as never;

describe('readVersionFacts', () => {
  it('gives only the number and "after the report", never the words', async () => {
    const rows = [
      { body: 'SECRET older', replaced_at: T('17:20') },
      { body: 'SECRET newer', replaced_at: T('17:50') },
    ];
    const r = await readVersionFacts(db({ data: rows, error: null }), report, edited);
    expect(r).toEqual({ edits: 2, after: 'some' });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });
  it('a never edited message is not even read', async () => {
    const d = db({ data: [], error: null });
    await expect(readVersionFacts(d, report, { editedAt: null, deletedAt: null })).resolves.toBe('none');
    expect((d as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).not.toHaveBeenCalled();
  });
  it('no kept versions (cleared): no line', async () => {
    await expect(readVersionFacts(db({ data: [], error: null }), report, edited)).resolves.toBe('none');
  });
  it('a report made by a coach (refused): no line', async () => {
    await expect(readVersionFacts(db({ data: null, error: { code: '42501' } }), report, edited)).resolves.toBe('none');
  });
  it('any other read failure: null, so the line says Edited', async () => {
    await expect(readVersionFacts(db({ data: null, error: { code: 'XX000' } }), report, edited)).resolves.toBeNull();
    const boom = { rpc: vi.fn().mockRejectedValue(new Error('x')) } as never;
    await expect(readVersionFacts(boom, report, edited)).resolves.toBeNull();
  });
  it('a deleted message: the last wording is not an edit', async () => {
    const rows = [{ body: 'only', replaced_at: T('17:52') }];
    await expect(readVersionFacts(db({ data: rows, error: null }), report, { editedAt: null, deletedAt: T('17:52') })).resolves.toBe('none');
    await expect(readVersionFacts(db({ data: rows, error: null }), report, { editedAt: T('17:40'), deletedAt: T('17:52') })).resolves.toBe('none');
  });
});

describe('a photo-only report whose message got words later', () => {
  const photo = { ...report, body: '' };
  it('has no version row, but the edit is counted (edited_at after the report)', async () => {
    await expect(readVersionFacts(db({ data: [], error: null }), photo, edited)).resolves.toEqual({ edits: 1, after: 'all' });
  });
  it('a coach-made report still has no line', async () => {
    await expect(readVersionFacts(db({ data: null, error: { code: '42501' } }), photo, edited)).resolves.toBe('none');
  });
  it('never edited: no line', async () => {
    await expect(readVersionFacts(db({ data: [], error: null }), photo, { editedAt: null, deletedAt: null })).resolves.toBe('none');
  });
});

describe('readAllVersionFacts', () => {
  it('runs at most the limit at once and keeps every result', async () => {
    let running = 0;
    let peak = 0;
    const rpc = vi.fn(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { data: [{ body: 'x', replaced_at: T('17:40') }], error: null };
    });
    const reports = Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, createdAt: T('17:35'), messageId: 'm1', body: 'reported' }));
    const out = await readAllVersionFacts({ rpc } as never, reports, () => edited, 3);
    expect(peak).toBe(3);
    expect(out.size).toBe(10);
    expect(rpc).toHaveBeenCalledTimes(10);
  });
});

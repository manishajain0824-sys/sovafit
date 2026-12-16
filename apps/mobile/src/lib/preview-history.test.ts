import { describe, expect, it } from 'vitest';
import { sampleLog } from './log-fixtures';
import { buildPreviewHistory, HISTORY_SESSIONS } from './preview-history';

const EX = '00000000-0000-4000-8000-000000000004';
const ex = [{ exerciseId: EX, name: 'Bench press' }];
const session = (day: number, kg: number) => {
  const log = sampleLog({ status: 'completed', finishedAt: `2026-11-${String(day).padStart(2, '0')}T09:00:00.000Z` });
  log.blocks[0].exercises[0].sets[0].actualWeightKg = kg;
  return { finishedAt: log.finishedAt!, doc: log };
};

describe('buildPreviewHistory', () => {
  it('is empty with no session of these exercises', () => {
    const h = buildPreviewHistory([], ex, 'kg', 'UTC');
    expect(h.empty).toBe(true);
    expect(h.bars).toEqual([]);
  });

  it('draws the last six sessions oldest first, with one top-set line per exercise', () => {
    const sessions = [9, 8, 7, 6, 5, 4, 3].map((d) => session(d, 50 + d)); // newest first
    const h = buildPreviewHistory(sessions, ex, 'kg', 'UTC');
    expect(h.bars).toHaveLength(HISTORY_SESSIONS);
    expect(h.bars.map((b) => b.date)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09']);
    expect(h.lines[0].sets.map((t) => t?.weightKg)).toEqual([54, 55, 56, 57, 58, 59]);
    expect(h.lines[0].topText).toBe('Top set 59 kg');
    expect(h.lines[0].needsMore).toBe(false);
  });

  it('needs two sessions before a line', () => {
    const h = buildPreviewHistory([session(9, 60)], ex, 'kg', 'UTC');
    expect(h.lines[0].needsMore).toBe(true);
    expect(h.lines[0].topText).toBe('Top set 60 kg');
  });

  it('ignores sessions that did none of these exercises', () => {
    const other = [{ exerciseId: '00000000-0000-4000-8000-0000000000ff', name: 'Squat' }];
    expect(buildPreviewHistory([session(9, 60)], other, 'kg', 'UTC').empty).toBe(true);
  });
});

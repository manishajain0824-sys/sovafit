import { describe, expect, it, vi } from 'vitest';
import { amrapScoresOf, finishLog, startAmrap, tapRound, type AmrapScore } from '@caltracker/shared';
import { AMRAP_SCORES_KEPT, afterServerRead, amrapScoresKey, createAmrapScoreList, parseAmrapScores, withScores } from './amrap-scores';
import { amrapSampleLog, memoryStorage } from './log-fixtures';

const T0 = Date.parse('2026-11-05T09:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const score = (logId: string, at: number, rounds = 3, key = 'k'): AmrapScore => ({ key, logId, at: new Date(at).toISOString(), rounds });

/** Cindy finished with `rounds` rounds. */
function finished(rounds: number) {
  const { log, blockId } = amrapSampleLog();
  let l = startAmrap(log, blockId, T0);
  for (let i = 1; i <= rounds; i++) l = tapRound(l, blockId, T0 + i * 60_000);
  return finishLog(l, new Date(T0 + 21 * 60_000).toISOString());
}

describe('the offline AMRAP score list', () => {
  it('is kept per account, and sign-out clears it with every caltracker. key', () => {
    expect(amrapScoresKey('user-1')).toBe('caltracker.amrapScores.user-1');
  });

  it('reads only well-formed entries; anything unreadable is none', () => {
    const ok = score('a', T0);
    expect(parseAmrapScores(JSON.stringify([ok, { key: 'k' }, null, { ...ok, rounds: -1 }]))).toEqual([ok]);
    expect(parseAmrapScores('not json')).toEqual([]);
    expect(parseAmrapScores(null)).toEqual([]);
  });

  it('a log’s scores replace its earlier ones; newest first; capped', () => {
    const list = withScores([score('a', T0, 2), score('b', T0 + DAY)], [score('a', T0, 4)]);
    expect(list.map((s) => [s.logId, s.rounds])).toEqual([['b', 3], ['a', 4]]);
    const many = Array.from({ length: AMRAP_SCORES_KEPT + 5 }, (_, i) => score(`l${i}`, T0 + i));
    expect(withScores([], many)).toHaveLength(AMRAP_SCORES_KEPT);
  });

  it('after a server read: the server’s scores, plus recent ones added here that it does not have yet', () => {
    const server = [score('a', T0)];
    const local = [score('a', T0, 9), score('b', T0 + DAY), score('old', T0 - 30 * DAY)];
    const next = afterServerRead(server, local, T0 + 2 * DAY);
    expect(next.map((s) => [s.logId, s.rounds])).toEqual([['b', 3], ['a', 3]]);
  });

  it('a score saved on this phone is added at once (before the upload); a refresh keeps it until the server has it', async () => {
    const storage = memoryStorage();
    const log = finished(4);
    let serverLogs: typeof log[] = [];
    const list = createAmrapScoreList({ storage, fetchLogs: () => Promise.resolve(serverLogs), now: () => T0 + DAY });
    const added = await list.add('user-1', log);
    expect(added).toEqual(amrapScoresOf(log));
    expect(added[0].rounds).toBe(4);
    expect(await list.refresh('user-1')).toEqual(added);
    serverLogs = [log];
    expect(await list.refresh('user-1')).toEqual(added);
    expect(parseAmrapScores(storage.map.get('caltracker.amrapScores.user-1')!)).toEqual(added);
  });

  it('a failed server read leaves the list as it is and never throws; an unfinished log adds nothing', async () => {
    const storage = memoryStorage();
    const fetchLogs = vi.fn(() => Promise.reject(new Error('offline')));
    const list = createAmrapScoreList({ storage, fetchLogs, now: () => T0 });
    const log = finished(2);
    await list.add('user-1', log);
    await expect(list.refresh('user-1')).resolves.toEqual(amrapScoresOf(log));
    const { log: open } = amrapSampleLog();
    expect(await list.add('user-1', open)).toEqual(amrapScoresOf(log));
    expect(await list.load('user-2')).toEqual([]);
  });
});

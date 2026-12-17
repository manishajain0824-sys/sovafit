import { describe, expect, it } from 'vitest';
import { weeklyDraftMessage, weeklySummary, type WeeklyDraftInput } from '../../src/insights/weekly';
import { findClientForbiddenTopic, findInsightBannedWord } from '../../src/insights/wording';

const base: WeeklyDraftInput = {
  weekStart: '2026-12-14',
  scheduled: [
    { date: '2026-12-14', done: true },
    { date: '2026-12-16', done: false },
    { date: '2026-12-18', done: true },
    { date: '2026-12-21', done: false }, // next week: ignored
  ],
  completedSessions: 3,
  feels: [3, 4, 4],
  prs: 1,
  days: [
    { date: '2026-12-14', kcal: 2000, proteinG: 120, targetKcal: 2200, targetProteinG: 150 },
    { date: '2026-12-15', kcal: null, proteinG: null, targetKcal: 2200, targetProteinG: 150 },
    { date: '2026-12-16', kcal: 1800, proteinG: 100, targetKcal: 2000, targetProteinG: 150 },
    { date: '2026-12-13', kcal: 5000, proteinG: 300, targetKcal: 2200, targetProteinG: 150 }, // before: ignored
  ],
  weighIns: [
    { date: '2026-12-10', kg: 80.4 },
    { date: '2026-12-12', kg: 80.2 },
    { date: '2026-12-15', kg: 79.9 },
    { date: '2026-12-19', kg: 79.6 },
  ],
  sleepHours: [7, 6.5, 8],
  openInsights: 2,
};

describe('weeklySummary', () => {
  it('counts the week only and averages logged days against their own targets', () => {
    const s = weeklySummary(base);
    expect(s).toEqual({
      weekStart: '2026-12-14',
      weekEnd: '2026-12-20',
      sessionsDone: 3,
      sessionsPlanned: 3,
      plannedDone: 2,
      prs: 1,
      avgFeel: 3.7,
      daysLogged: 2,
      avgKcal: 1900,
      avgKcalTarget: 2100,
      avgProteinG: 110,
      avgProteinTarget: 150,
      weightChangeKg: -0.6,
      weighIns: 2,
      avgSleepHours: 7.2,
      openInsights: 2,
    });
  });

  it('says nothing (null) rather than 0 when there is no data', () => {
    const s = weeklySummary({ ...base, feels: [], days: [], weighIns: [{ date: '2026-12-15', kg: 80 }], sleepHours: [] });
    expect(s.avgFeel).toBeNull();
    expect(s.daysLogged).toBe(0);
    expect(s.avgKcal).toBeNull();
    expect(s.avgKcalTarget).toBeNull();
    expect(s.weightChangeKg).toBeNull();
    expect(s.avgSleepHours).toBeNull();
  });
});

describe('weeklyDraftMessage', () => {
  it('names the sessions completed, never weight, intake or misses', () => {
    const m = weeklyDraftMessage('Ana', weeklySummary(base));
    expect(m).toBe('Hi Ana, thanks for this week: 3 sessions done. How are you feeling about next week?');
    expect(findClientForbiddenTopic(m)).toBeNull();
    expect(findInsightBannedWord(m)).toBeNull();
  });
  it('asks an open question when nothing was completed, and copes with a missing name', () => {
    const m = weeklyDraftMessage('  ', weeklySummary({ ...base, completedSessions: 0 }));
    expect(m).toBe('Hi there, how did this week go for you? Anything I can help with for next week?');
    expect(findClientForbiddenTopic(m)).toBeNull();
  });
  it('says "session" for one', () => {
    expect(weeklyDraftMessage('Bo', weeklySummary({ ...base, completedSessions: 1 }))).toContain('1 session done');
  });
});

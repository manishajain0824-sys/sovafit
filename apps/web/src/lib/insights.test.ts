import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findCausalPhrase, findInsightBannedWord } from '@caltracker/shared';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  CLIENT_CARDS,
  INSIGHT_RULES,
  STATUS_LABEL,
  actionHref,
  actionLog,
  cleanRuleParams,
  draftBellLine,
  draftMessageIssue,
  evidenceView,
  filterByCategory,
  insightBellLine,
  isClosed,
  periodText,
  summaryTiles,
  weekText,
  type InsightRow,
} from './insights';

const MIG = join(__dirname, '../../../../supabase/migrations');
const SQL = readFileSync(join(MIG, readdirSync(MIG).filter((f) => f.includes('_i1_insights')).sort().at(-1)!), 'utf8');

describe('I1 rules match the database', () => {
  it('has the same keys, bounds and defaults as private.automation_check_params / automation_defaults', () => {
    const specs = JSON.parse(/v_specs constant jsonb := '(\{[\s\S]*?\n {2}\})'/.exec(SQL)![1]!) as Record<string, Record<string, [number, number] | 'bool'>>;
    const defaults: Record<string, Record<string, number>> = {};
    const fn = /function private\.automation_defaults[\s\S]*?\$\$;/.exec(SQL)![0];
    for (const m of fn.matchAll(/when '(\w+)' then '(\{[^']*\})'::jsonb/g)) defaults[m[1]!] = JSON.parse(m[2]!) as Record<string, number>;
    expect(INSIGHT_RULES.map((r) => r.key).sort()).toEqual(Object.keys(specs).filter((k) => !['checkin_reminder', 'missed_session', 'quiet_week', 'rescan', 'training_day'].includes(k)).sort());
    for (const r of INSIGHT_RULES) {
      // client_card (a bool) is the coach's separate client-card switch, covered by the CLIENT_CARDS test below.
      const numeric = Object.fromEntries(Object.entries(specs[r.key]!).filter(([, v]) => v !== 'bool'));
      expect(Object.fromEntries(r.fields.map((f) => [f.id, [f.min, f.max]]))).toEqual(numeric);
      for (const f of r.fields) expect(defaults[r.key]?.[f.id]).toBe(f.default);
    }
  });
  it('cleanRuleParams fills defaults and refuses out-of-range or unknown values', () => {
    expect(cleanRuleParams('protein_under', {})).toEqual({ pct: 80, days: 4 });
    expect(cleanRuleParams('protein_under', { days: 7 })).toEqual({ pct: 80, days: 7 });
    expect(cleanRuleParams('protein_under', { days: 8 })).toBeNull();
    expect(cleanRuleParams('protein_under', { days: 4.5 })).toBeNull();
    expect(cleanRuleParams('protein_under', { nope: 1 })).toBeNull();
    expect(cleanRuleParams('unknown', {})).toBeNull();
  });
  it('every category the database allows has a label', () => {
    for (const m of SQL.matchAll(/when '\w+' then '(\w+)'/g)) if (CATEGORIES.includes(m[1] as never)) expect(CATEGORY_LABEL[m[1] as keyof typeof CATEGORY_LABEL]).toBeTruthy();
    for (const c of ['attendance', 'effort', 'nutrition', 'logging', 'progress', 'recovery', 'combined', 'body']) expect(CATEGORIES).toContain(c);
  });
});

describe('words', () => {
  const all = [
    ...Object.values(STATUS_LABEL),
    ...Object.values(CATEGORY_LABEL),
    ...INSIGHT_RULES.flatMap((r) => [r.name, r.summary, ...r.fields.map((f) => f.label)]),
    draftBellLine('Maya'),
    insightBellLine('Maya', 'Logging dropped'),
  ];
  it('never uses a banned word or states a cause', () => {
    for (const t of all) {
      expect(findInsightBannedWord(t), t).toBeNull();
      expect(findCausalPhrase(t), t).toBeNull();
    }
  });
  it('evidence and baseline text never states a cause either', () => {
    const samples = [
      evidenceView('lower_output_intake', { output: { share: 0.7, baselineSessions: 3.8 }, intake: { share: 0.8, loggedDays: 5 } }),
      evidenceView('sleep_shift', { recentAvg: 6, baselineAvg: 7.4 }),
      evidenceView('weekday_misses', { weekday: 4, dates: ['2026-11-12', '2026-11-19'], missed: 1, otherDaysRate: 0.9 }),
    ];
    for (const e of samples) for (const t of [e.baseline, e.areas ?? '', ...e.lines.flatMap((l) => [l.label, l.value])]) expect(findCausalPhrase(t), t).toBeNull();
  });
});

describe('dates', () => {
  it('formats a period', () => {
    expect(periodText('2026-12-08', '2026-12-14')).toBe('8 to 14 Dec');
    expect(periodText('2026-11-28', '2026-12-04')).toBe('28 Nov to 4 Dec');
    expect(periodText('2026-12-08', '2026-12-08')).toBe('8 Dec');
    expect(periodText('bad', 'x')).toBe('');
  });
  it('names a draft week from its Monday', () => {
    expect(weekText('2026-12-08')).toBe('Week of 8 to 14 Dec');
    expect(weekText('2026-12-29')).toBe('Week of 29 Dec to 4 Jan');
  });
});

describe('evidenceView', () => {
  it('shows a missing value as Not logged, never 0', () => {
    const e = evidenceView('sleep_shift', {});
    expect(e.lines.map((l) => l.value)).toEqual(['Not logged', 'Not logged']);
    expect(evidenceView('protein_under', {}).lines[0]!.value).toBe('Not logged');
  });
  it('lists sessions that felt harder at the same load', () => {
    const e = evidenceView('harder_same_load', { sessions: [{ date: '2026-12-01', volumeKg: 1800, feel: 4 }, { date: '2026-12-08', volumeKg: 1800, feel: null }], medianFeel: 3 });
    expect(e.table!.head).toEqual(['Day', 'Training volume', 'Felt']);
    expect(e.table!.rows).toEqual([['1 Dec', '1,800 kg', 'Hard'], ['8 Dec', '1,800 kg', 'Not logged']]);
  });
  it('writes the combined insight with its baseline and areas to check', () => {
    const e = evidenceView('lower_output_intake', { output: { share: 0.72, baselineSessions: 3.8 }, intake: { share: 0.81, loggedDays: 5 } });
    expect(e.lines).toEqual([
      { label: 'Training volume, of their 4-week average', value: '72%' },
      { label: 'Avg logged calories, of day target', value: '81%' },
      { label: 'Logged days', value: '5' },
    ]);
    expect(e.baseline).toBe('Compared with their own baseline: previous 4 weeks, avg 3.8 sessions a week.');
    expect(e.areas).toBe('Areas to check: Schedule, workload, appetite, motivation, tracking habits.');
  });
  it('says Not enough data for a thin weight trend', () => {
    expect(evidenceView('weight_vs_plan', { weighIns: 2, loggedDays: 9 }).lines[0]).toEqual({ label: 'Weight change', value: 'Not enough data' });
  });
  it('survives damaged evidence and unknown rules', () => {
    expect(evidenceView('harder_same_load', { sessions: 'x' }).table!.rows).toEqual([]);
    expect(evidenceView('nope', { a: 1 }).lines).toEqual([]);
  });
});

describe('list helpers', () => {
  const row = (over: Partial<InsightRow>): InsightRow => ({
    id: 'i', clientId: 'c', clientName: 'Maya Reyes', ruleKey: 'logging_dropped', category: 'logging', status: 'new', sufficiency: 'enough', periodStart: '2026-12-01', periodEnd: '2026-12-07',
    severity: 1, title: 't', summary: 's', evidence: {}, coachNote: null, dismissReason: null, actions: [], lastSeenAt: '2026-12-08T00:00:00Z', ...over,
  });
  it('filters by category', () => {
    const rows = [row({ id: '1' }), row({ id: '2', category: 'effort' })];
    expect(filterByCategory(rows, 'all')).toHaveLength(2);
    expect(filterByCategory(rows, 'effort').map((r) => r.id)).toEqual(['2']);
  });
  it('knows closed statuses', () => {
    expect(isClosed('resolved') && isClosed('dismissed')).toBe(true);
    expect(isClosed('monitoring')).toBe(false);
  });
  it('sends the action links to the client page', () => {
    expect(actionHref('message', 'c1')).toBe('/messages/c1');
    expect(actionHref('review_targets', 'c1')).toBe('/clients/c1/nutrition');
    expect(actionHref('dismiss', 'c1')).toBeNull();
  });
  it('writes what the coach did', () => {
    expect(actionLog([{ action: 'reviewed', at: '2026-12-09T10:00:00Z' }, { action: 'weird', at: '2026-12-09T10:00:00Z' }])).toEqual(['Marked reviewed, 9 Dec']);
  });
});

describe('draft', () => {
  it('checks the message length', () => {
    expect(draftMessageIssue('  ')).toBe('Write a message first.');
    expect(draftMessageIssue('Hi')).toBeNull();
    expect(draftMessageIssue('x'.repeat(2001))).toContain('2,000');
  });
  it('builds the summary tiles with Not logged and Not enough data', () => {
    const t = Object.fromEntries(
      summaryTiles({ sessionsDone: 2, sessionsPlanned: 4, prs: 1, avgFeel: 4, daysLogged: 5, avgKcal: 2050, avgKcalTarget: 2300, avgProteinG: null, avgProteinTarget: 150, weightChangeKg: null, weighIns: 2, avgSleepHours: null, openInsights: 0 }, 'kg').map((x) => [x.label, x.value]),
    );
    expect(t['Sessions']).toBe('2 of 4');
    expect(t['Avg feel']).toBe('Hard');
    expect(t['Days logged']).toBe('5 of 7');
    expect(t['Avg calories / target']).toBe('2,050 / 2,300 kcal');
    expect(t['Avg protein / target']).toBe('Not logged');
    expect(t['Weight change']).toBe('Not enough data (2 weigh-ins)');
    expect(t['Avg sleep']).toBe('Not logged');
    expect(t['Open insights']).toBe('0');
  });
});

describe('client cards (I1 PR5 settings)', () => {
  const sql = SQL;
  it('mirrors the migration: training_day is a key with no params, client_card is a protein_under bool defaulting off', () => {
    expect(CLIENT_CARDS.map((c) => c.id)).toEqual(['training_day', 'protein_ideas']);
    expect(sql).toContain("when 'training_day' then '{}'::jsonb");
    expect(sql).toContain('"client_card": false');
    expect(sql).toContain('"client_card": "bool"');
  });
  it('uses the approved card names and never states a cause', () => {
    expect(CLIENT_CARDS.map((c) => c.name)).toEqual(['Training day card', 'Protein ideas card for the client']);
    for (const c of CLIENT_CARDS) expect(findCausalPhrase(`${c.name} ${c.summary}`)).toBeNull();
  });
});

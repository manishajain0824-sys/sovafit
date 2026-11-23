import { describe, expect, it } from 'vitest';
import { cycleView, type AssessmentSummary, type CycleSummary } from '../../src/assessment/cycle';
import {
  assessmentNeedsSomething,
  assessmentStatus,
  assessmentStatusLabel,
  compareAssessmentNeed,
  nextAssessment,
  savedItemsPhrase,
  type AssessmentStatus,
} from '../../src/assessment/status';

const a = (slot: AssessmentSummary['slot'], status: AssessmentSummary['status'], assessedOn = '2026-10-26'): AssessmentSummary => ({
  id: `${slot}-${status}-${assessedOn}`,
  slot,
  status,
  assessedOn,
  score: status === 'done' ? 70 : null,
});
const cycle = (number: number, ...assessments: AssessmentSummary[]): CycleSummary => ({ id: `c${number}`, number, assessments });
const TODAY = '2026-11-23';

describe('assessmentStatus', () => {
  it('no cycles: Initial not done', () => {
    expect(assessmentStatus([], TODAY)).toEqual({ kind: 'initial_not_done' });
  });
  it('a draft: in progress, with its id', () => {
    const s = assessmentStatus([cycle(1, a('initial', 'draft', TODAY))], TODAY);
    expect(s).toEqual({ kind: 'in_progress', slot: 'initial', assessmentId: `initial-draft-${TODAY}`, startedOn: TODAY });
    expect(assessmentStatusLabel(s)).toBe('Initial in progress');
  });
  it('Retest 1 is due 28 days after the Initial', () => {
    const s = assessmentStatus([cycle(1, a('initial', 'done', '2026-10-26'))], TODAY);
    expect(s).toMatchObject({ kind: 'due', slot: 'retest_1', dueOn: '2026-11-23', initialOn: '2026-10-26' });
    expect(assessmentStatusLabel(s)).toBe('Retest 1 due');
  });
  it('before then: coming up, in N days', () => {
    const s = assessmentStatus([cycle(1, a('initial', 'done', '2026-11-01'))], TODAY);
    expect(s).toMatchObject({ kind: 'coming_up', days: 6 });
    expect(assessmentStatusLabel(s)).toBe('Retest 1 in 6 days');
    expect(assessmentStatusLabel({ ...(s as Extract<AssessmentStatus, { kind: 'coming_up' }>), days: 1 })).toBe('Retest 1 in 1 day');
  });
  it('Retest 1 done: done', () => {
    const s = assessmentStatus([cycle(1, a('initial', 'done', '2026-10-01'), a('retest_1', 'done', '2026-11-18'))], TODAY);
    expect(s).toEqual({ kind: 'done', slot: 'retest_1', on: '2026-11-18' });
    expect(assessmentStatusLabel(s)).toBe('✓ Retest 1 done');
  });
  it('an in-person one filed under Past cycles (number 0) never counts as the current Initial', () => {
    const filed = cycle(0, { ...a('initial', 'done', '2026-11-20'), inPerson: true });
    expect(assessmentStatus([filed, cycle(1, a('initial', 'done', '2026-11-01'))], TODAY)).toMatchObject({ kind: 'coming_up' });
    expect(cycleView([filed, cycle(1, a('initial', 'done'))]).current?.number).toBe(1);
    expect(cycleView([filed, cycle(1, a('initial', 'done'))]).past.map((c) => c.number)).toEqual([0]);
  });
  it('lists past cycles newest first by date, filed in-person ones among them', () => {
    const older = cycle(0, { ...a('initial', 'done', '2026-09-01'), inPerson: true });
    const newer = cycle(-1, { ...a('initial', 'done', '2026-10-20'), inPerson: true });
    const c1 = cycle(1, a('initial', 'done', '2026-10-01'), a('retest_1', 'done', '2026-10-29'));
    const c2 = cycle(2, a('initial', 'done', '2026-11-10'));
    expect(cycleView([older, newer, c1, c2]).past.map((c) => c.number)).toEqual([1, -1, 0]);
  });
});

describe('nextAssessment', () => {
  it('starts the Initial (a new cycle) for a new client', () => {
    expect(nextAssessment([])).toEqual({ kind: 'start', slot: 'initial', newCycle: true });
  });
  it('resumes a draft', () => {
    expect(nextAssessment([cycle(1, a('initial', 'draft'))])).toMatchObject({ kind: 'resume', slot: 'initial' });
  });
  it('starts Retest 1, then Retest 2, then a new cycle', () => {
    expect(nextAssessment([cycle(1, a('initial', 'done'))])).toEqual({ kind: 'start', slot: 'retest_1', newCycle: false });
    expect(nextAssessment([cycle(1, a('initial', 'done'), a('retest_1', 'done'))])).toEqual({ kind: 'start', slot: 'retest_2', newCycle: false });
    expect(nextAssessment([cycle(1, a('initial', 'done'), a('retest_1', 'done'), a('retest_2', 'done'))])).toEqual({ kind: 'start', slot: 'initial', newCycle: true });
  });
});

describe('compareAssessmentNeed', () => {
  it('sorts by what needs doing', () => {
    const list: AssessmentStatus[] = [
      { kind: 'done', slot: 'retest_1', on: '2026-11-18' },
      { kind: 'coming_up', slot: 'retest_1', dueOn: '2026-11-29', days: 6, initialOn: '2026-11-01' },
      { kind: 'coming_up', slot: 'retest_1', dueOn: '2026-11-25', days: 2, initialOn: '2026-10-28' },
      { kind: 'in_progress', slot: 'initial', assessmentId: 'x', startedOn: TODAY },
      { kind: 'due', slot: 'retest_1', dueOn: '2026-11-23', initialOn: '2026-10-26' },
      { kind: 'initial_not_done' },
    ];
    expect([...list].sort(compareAssessmentNeed).map((s) => (s.kind === 'coming_up' ? `${s.kind}:${s.days}` : s.kind))).toEqual([
      'initial_not_done', 'due', 'in_progress', 'coming_up:2', 'coming_up:6', 'done',
    ]);
    expect(list.filter(assessmentNeedsSomething)).toHaveLength(3);
  });
});

describe('savedItemsPhrase', () => {
  it('names assessments and forms together', () => {
    expect(savedItemsPhrase(1, 1)).toBe('1 saved assessment and 1 saved form');
    expect(savedItemsPhrase(2, 0)).toBe('2 saved assessments');
    expect(savedItemsPhrase(0, 3)).toBe('3 saved forms');
    expect(savedItemsPhrase(0, 0)).toBeNull();
  });
});

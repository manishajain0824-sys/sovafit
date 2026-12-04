import { describe, expect, it } from 'vitest';
import { attentionGroups, type ClientCheck } from '@caltracker/shared';
import { assessmentReasons, attentionCounts, attentionEntries, attentionRows, dayWord, filterOf, fixFor, isAssessmentReason, reasonFlagLine, reasonLine, type HomeReason } from './home-attention';

// Saturday 7 November 2026.
const TODAY = '2026-11-07';

const check = (clientId: string, reasons: ClientCheck['reasons']): ClientCheck => ({
  clientId,
  reasons,
  status: 'needs_attention',
  lastWorkoutOn: null,
  week: { done: 0, planned: 0 },
  program: null,
});

describe('attentionEntries', () => {
  const groups = attentionGroups([
    check('ana', [{ kind: 'nothing_planned' }]),
    check('jordan', [{ kind: 'missed', count: 2, lastMissedOn: '2026-11-05' }, { kind: 'program_ending', assignmentId: 'a', endDate: '2026-11-13', daysLeft: 6 }]),
    check('leo', [{ kind: 'program_ending', assignmentId: 'b', endDate: '2026-11-09', daysLeft: 2 }]),
    check('mia', [{ kind: 'missed_in_a_row', count: 3, lastMissedOn: '2026-11-06' }]),
    check('sam', [{ kind: 'new_bests', count: 2 }]),
    check('quinn', [{ kind: 'quiet', days: 8, atLeast: false }]),
  ]);
  const entries = attentionEntries(groups, [
    { clientId: 'ana', lastScanOn: '2026-10-04' },
    { clientId: 'zoe', lastScanOn: null },
  ]);

  it('lists each client once, most urgent first, scans-only last, and leaves out new bests', () => {
    expect(entries.map((e) => e.clientId)).toEqual(['mia', 'jordan', 'leo', 'ana', 'quinn', 'zoe']);
    expect(entries.find((e) => e.clientId === 'sam')).toBeUndefined();
  });

  it('puts a submitted form first, once per client, with its flags and a Review button', () => {
    const withForms = attentionEntries(groups, [], new Set(), [
      { id: 'f2', clientId: 'leo', name: 'Initial client interview', flagCount: 2 },
      { id: 'f1', clientId: 'leo', name: 'Older form', flagCount: 0 },
      { id: 'f3', clientId: 'vera', name: 'Nutrition habits', flagCount: 0 },
    ]);
    expect(withForms.map((e) => e.clientId).slice(0, 2)).toEqual(['leo', 'vera']);
    const leo = withForms.find((e) => e.clientId === 'leo')!;
    expect(leo.reasons.map((r) => r.kind)).toEqual(['form_submitted', 'program_ending']);
    const r = leo.reasons[0]!;
    expect(reasonLine(r, '2026-11-07')).toBe('Sent “Initial client interview”');
    expect(reasonFlagLine(r)).toBe('2 to follow up');
    expect(reasonFlagLine(withForms.find((e) => e.clientId === 'vera')!.reasons[0]!)).toBeNull();
    expect(fixFor(r, 'leo', 'Leo Park')).toEqual({ label: 'Review', href: '/clients/leo/forms/f2', ariaLabel: "Review Leo Park's Initial client interview" });
    expect(filterOf('form_submitted')).toBe('forms');
  });

  it('lists a flag the client added in the app, after forms, with the client note and a View button', () => {
    const withFlags = attentionEntries(groups, [], new Set(), [{ id: 'f1', clientId: 'leo', name: 'Intake', flagCount: 0 }], [], [
      { clientId: 'vera', firstName: 'Vera', flag: { region: 'knee', side: 'R', type: 'pain' }, change: 'added', clientNote: 'Sharp when I go deep' },
      { clientId: 'vera', firstName: 'Vera', flag: { region: 'neck', side: 'centre', type: 'pain' }, change: 'updated', clientNote: '' },
      { clientId: 'leo', firstName: 'Leo', flag: { region: 'ankle', side: 'L', type: 'injury' }, change: 'healed', clientNote: '' },
    ]);
    expect(withFlags.map((e) => e.clientId).slice(0, 2)).toEqual(['leo', 'vera']);
    const vera = withFlags.find((e) => e.clientId === 'vera')!;
    expect(vera.reasons.map((r) => r.kind)).toEqual(['flag_changed']);
    const r = vera.reasons[0]!;
    expect(reasonLine(r, TODAY)).toBe('Vera added: Right knee · Pain');
    expect(reasonFlagLine(r)).toBe('“Sharp when I go deep”');
    expect(fixFor(r, 'vera', 'Vera Lind')).toEqual({ label: 'View', href: '/clients/vera/limitations', ariaLabel: "View Vera Lind's injuries and limitations" });
    expect(filterOf('flag_changed')).toBeNull();
    expect(withFlags.find((e) => e.clientId === 'leo')!.reasons.map((x) => x.kind)).toEqual(['form_submitted', 'flag_changed', 'program_ending']);
  });

  it("keeps a client's reasons in urgency order", () => {
    expect(entries.find((e) => e.clientId === 'jordan')!.reasons.map((r) => r.kind)).toEqual(['missed', 'program_ending']);
    expect(entries.find((e) => e.clientId === 'ana')!.reasons.map((r) => r.kind)).toEqual(['nothing_planned', 'scan_due']);
  });

  it('counts clients per chip, a client under every chip they belong to', () => {
    expect(attentionCounts(entries)).toEqual({ all: 6, assessments: 0, missed: 2, plan: 2, scan: 2, forms: 0 });
  });

  it('shows the most urgent reason plus how many more, or the filtered reason when a chip is on', () => {
    const all = attentionRows(entries, 'all');
    expect(all.find((r) => r.clientId === 'jordan')).toMatchObject({ reason: { kind: 'missed' }, more: 1 });
    const plan = attentionRows(entries, 'plan');
    expect(plan.map((r) => r.clientId)).toEqual(['jordan', 'leo']);
    expect(plan[0]).toMatchObject({ reason: { kind: 'program_ending' }, more: 1 });
    const scan = attentionRows(entries, 'scan');
    expect(scan.map((r) => [r.clientId, r.more])).toEqual([['ana', 1], ['zoe', 0]]);
  });

  it('never calls a client quiet while they are training right now', () => {
    const quiet = attentionGroups([check('quinn', [{ kind: 'quiet', days: 8, atLeast: false }])]);
    expect(attentionEntries(quiet, [], new Set(['quinn']))).toEqual([]);
    expect(attentionEntries(quiet, [{ clientId: 'quinn', lastScanOn: null }], new Set(['quinn']))[0]!.reasons.map((r) => r.kind)).toEqual(['scan_due']);
  });

  it('is empty when nobody needs anything', () => {
    const none = attentionEntries(attentionGroups([check('sam', [{ kind: 'new_bests', count: 1 }])]), []);
    expect(none).toEqual([]);
    expect(attentionCounts(none)).toEqual({ all: 0, assessments: 0, missed: 0, plan: 0, scan: 0, forms: 0 });
  });
});

describe('assessment reasons (AS6)', () => {
  const T = '2026-11-23';
  const clients = [
    { id: 'tom', name: 'Tom Reyes', joinedOn: '2026-11-19', status: { kind: 'initial_not_done' as const } },
    { id: 'new', name: 'Ada New', joinedOn: '2026-11-22', status: { kind: 'initial_not_done' as const } },
    { id: 'maya', name: 'Maya Chen', joinedOn: '2026-09-01', status: { kind: 'due' as const, slot: 'retest_1' as const, dueOn: T, initialOn: '2026-10-26' } },
    { id: 'vera', name: 'Vera Kim', joinedOn: '2026-11-23', status: { kind: 'initial_not_done' as const } },
    // A long-standing client without assessments isn't listed (Assessments › Clients shows them).
    { id: 'old', name: 'Olu Long', joinedOn: '2026-06-01', status: { kind: 'initial_not_done' as const } },
  ];
  const reasons = assessmentReasons(clients, [{ id: 'a1', personName: 'vera  kim', status: 'done' }, { id: 'a2', personName: 'Ada New', status: 'draft' }], T);

  it('lists Initial not done after 3 days, Retest 1 due, and a matching in-person assessment', () => {
    expect(reasons).toEqual([
      { clientId: 'tom', reason: { kind: 'initial_not_done', joinedOn: '2026-11-19' } },
      { clientId: 'maya', reason: { kind: 'retest_due', slot: 'retest_1', initialOn: '2026-10-26' } },
      { clientId: 'vera', reason: { kind: 'in_person_unlinked', assessmentId: 'a1', count: 1 } },
    ]);
  });
  it('reads, fixes and filters them under Assessments', () => {
    const [tom, maya, vera] = reasons.map((r) => r.reason) as [HomeReason, HomeReason, HomeReason];
    expect(reasonLine(tom, T)).toBe('Initial not done · joined 4 days ago');
    expect(reasonLine(maya, T)).toBe('Retest 1 due · Initial 26 Oct');
    expect(reasonLine(vera, T)).toBe('Joined · 1 in-person assessment not linked');
    expect(fixFor(tom, 'tom', 'Tom Reyes')).toEqual({ label: 'Start Initial', href: '/clients/tom/limitations?start=1', ariaLabel: 'Start Initial for Tom Reyes' });
    expect(fixFor(maya, 'maya', 'Maya Chen').label).toBe('Start Retest 1');
    expect(fixFor(vera, 'vera', 'Vera Kim')).toMatchObject({ label: 'Add', href: '/assessments/in-person?add=a1' });
    expect([tom, maya, vera].every(isAssessmentReason)).toBe(true);
    const entries = attentionEntries(attentionGroups([check('sam', [{ kind: 'missed_in_a_row', count: 3, lastMissedOn: '2026-11-22' }])]), [], new Set(), [], reasons);
    expect(entries.map((e) => e.clientId)).toEqual(['tom', 'maya', 'sam', 'vera']);
    expect(attentionCounts(entries)).toMatchObject({ all: 4, assessments: 3, missed: 1 });
  });
});

describe('dayWord', () => {
  it('names nearby days plainly', () => {
    expect(dayWord(TODAY, TODAY)).toBe('today');
    expect(dayWord('2026-11-06', TODAY)).toBe('yesterday');
    expect(dayWord('2026-11-08', TODAY)).toBe('tomorrow');
    expect(dayWord('2026-11-05', TODAY)).toBe('Thursday');
    expect(dayWord('2026-11-13', TODAY)).toBe('Friday');
    expect(dayWord('2026-10-31', TODAY)).toBe('last Saturday');
    expect(dayWord('2026-11-14', TODAY)).toBe('next Saturday');
  });
});

describe('reasonLine and fixFor', () => {
  const cases: [HomeReason, string, string, string][] = [
    [{ kind: 'missed', count: 1, lastMissedOn: '2026-11-05' }, 'Missed Thursday', 'Message', '/messages/c'],
    [{ kind: 'missed', count: 2, lastMissedOn: '2026-11-05' }, 'Missed 2 workouts in the last 7 days', 'Message', '/messages/c'],
    [{ kind: 'missed_in_a_row', count: 3, lastMissedOn: '2026-11-06' }, 'Missed 3 workouts in a row', 'Message', '/messages/c'],
    [{ kind: 'program_ending', assignmentId: 'a', endDate: '2026-11-13', daysLeft: 6 }, 'Program ends Friday · nothing after', 'Assign', '/clients/c/training'],
    [{ kind: 'program_ending', assignmentId: 'a', endDate: TODAY, daysLeft: 0 }, 'Program ends today · nothing after', 'Assign', '/clients/c/training'],
    [{ kind: 'nothing_planned' }, 'Nothing planned in the next 7 days', 'Assign', '/clients/c/training'],
    [{ kind: 'quiet', days: 8, atLeast: false }, 'No workout in 8 days', 'Message', '/messages/c'],
    [{ kind: 'quiet', days: 30, atLeast: true }, 'No workout in 30+ days', 'Message', '/messages/c'],
    [{ kind: 'scan_due', lastScanOn: '2026-10-04' }, 'Last body scan 34 days ago', 'Add scan', '/clients/c/metrics?scan=1'],
    [{ kind: 'scan_due', lastScanOn: null }, 'No body scan yet', 'Add scan', '/clients/c/metrics?scan=1'],
  ];
  it.each(cases)('%j says "%s" and offers %s', (reason, line, label, href) => {
    expect(reasonLine(reason, TODAY)).toBe(line);
    expect(fixFor(reason, 'c', 'Ana Ruiz')).toMatchObject({ label, href });
  });

  it('labels each fix with the client', () => {
    expect(fixFor({ kind: 'nothing_planned' }, 'c', 'Ana Ruiz').ariaLabel).toBe('Assign to Ana Ruiz');
    expect(fixFor({ kind: 'quiet', days: 6, atLeast: false }, 'c', 'Ana Ruiz').ariaLabel).toBe('Message Ana Ruiz');
    expect(fixFor({ kind: 'scan_due', lastScanOn: null }, 'c', 'Ana Ruiz').ariaLabel).toBe('Add scan for Ana Ruiz');
  });
});

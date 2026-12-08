import { describe, expect, it } from 'vitest';
import { adherenceByClient, formsSentList, prDetailValue, prsList, type PlannedRow } from './overview-detail';
import type { ActivityPr } from './activity';

const TODAY = '2026-12-08';
const planned = (id: string, clientId: string, scheduledOn: string, logs: string[] = []): PlannedRow => ({ id, clientId, name: `W ${id}`, scheduledOn, logStatuses: logs });

describe('adherenceByClient', () => {
  const active = new Set(['a', 'b', 'c']);

  it('counts due and done per client as the overview does', () => {
    const rows = adherenceByClient(
      [
        planned('1', 'a', '2026-12-02', ['completed']),
        planned('2', 'a', '2026-12-04'),
        planned('3', 'b', '2026-12-03', ['completed']),
        // Today and not done yet: not due. Today and done: due and done.
        planned('4', 'b', TODAY),
        planned('5', 'b', TODAY, ['completed']),
      ],
      new Set(),
      active,
      { from: '2026-12-02', to: TODAY },
      TODAY,
    );
    expect(rows.map((r) => [r.clientId, r.done, r.due])).toEqual([
      ['a', 1, 2],
      ['b', 2, 2],
      ['c', 0, 0],
    ]);
    expect(rows[0]!.missed.map((m) => m.id)).toEqual(['2']);
  });

  it('counts a swap done instead as done, unless the workout itself is in progress', () => {
    const rows = adherenceByClient(
      [planned('1', 'a', '2026-12-02'), planned('2', 'a', '2026-12-03', ['in_progress'])],
      new Set(['1', '2']),
      new Set(['a']),
      { from: '2026-12-01', to: TODAY },
      TODAY,
    );
    expect(rows[0]).toMatchObject({ due: 2, done: 1 });
    expect(rows[0]!.missed.map((m) => m.id)).toEqual(['2']);
  });

  it('leaves out paused or removed clients and days outside the period', () => {
    const rows = adherenceByClient(
      [planned('1', 'x', '2026-12-02'), planned('2', 'a', '2026-11-20'), planned('3', 'a', '2026-12-10', ['completed'])],
      new Set(),
      new Set(['a']),
      { from: '2026-12-01', to: '2026-12-31' },
      TODAY,
    );
    expect(rows).toEqual([{ clientId: 'a', due: 0, done: 0, missed: [] }]);
  });

  it('puts the lowest adherence first, clients with nothing due last', () => {
    const rows = adherenceByClient(
      [planned('1', 'a', '2026-12-02', ['completed']), planned('2', 'b', '2026-12-02'), planned('3', 'b', '2026-12-03', ['completed'])],
      new Set(),
      new Set(['c', 'a', 'b']),
      { from: '2026-12-01', to: TODAY },
      TODAY,
    );
    expect(rows.map((r) => r.clientId)).toEqual(['b', 'a', 'c']);
  });
});

describe('formsSentList', () => {
  it('lists active clients’ forms, waiting ones first, newest first', () => {
    const rows = formsSentList(
      [
        { id: '1', clientId: 'a', name: 'Intake', status: 'submitted', createdAt: '2026-12-03T10:00:00Z', submittedAt: '2026-12-04T10:00:00Z' },
        { id: '2', clientId: 'a', name: 'Check-in', status: 'sent', createdAt: '2026-12-02T10:00:00Z', submittedAt: null },
        { id: '3', clientId: 'b', name: 'Check-in', status: 'sent', createdAt: '2026-12-05T10:00:00Z', submittedAt: null },
        { id: '4', clientId: 'paused', name: 'Check-in', status: 'sent', createdAt: '2026-12-05T10:00:00Z', submittedAt: null },
      ],
      new Set(['a', 'b']),
    );
    expect(rows.map((r) => r.id)).toEqual(['3', '2', '1']);
  });
});

describe('prsList', () => {
  const pr = (logId: string, exerciseId: string, kind: ActivityPr['kind'], achievedAt: string, clientId = 'a'): ActivityPr => ({ clientId, logId, exerciseId, kind, valueKg: 100, reps: null, achievedAt });

  it('lists each lift once (its heaviest record), newest first, active clients and the period only', () => {
    const rows = prsList(
      [
        pr('l1', 'sq', 'e1rm', '2026-12-03T10:00:00Z'),
        pr('l1', 'sq', 'heaviest', '2026-12-03T10:00:00Z'),
        pr('l2', 'bp', 'reps_at_weight', '2026-12-05T10:00:00Z'),
        pr('l3', 'bp', 'heaviest', '2026-11-20T10:00:00Z'),
        pr('l4', 'bp', 'heaviest', '2026-12-05T10:00:00Z', 'paused'),
      ],
      new Set(['a']),
      { from: '2026-12-01', to: TODAY },
      'UTC',
    );
    expect(rows.map((r) => [r.logId, r.exerciseId, r.kind])).toEqual([
      ['l2', 'bp', 'reps_at_weight'],
      ['l1', 'sq', 'heaviest'],
    ]);
  });
});

describe('prDetailValue', () => {
  it('writes every record as weight × reps (est. 1RM marked), in the coach’s units', () => {
    expect(prDetailValue({ kind: 'reps_at_weight', valueKg: 60, reps: 8 }, 'kg')).toBe('60 kg × 8');
    expect(prDetailValue({ kind: 'heaviest', valueKg: 100, reps: 5 }, 'kg')).toBe('100 kg × 5');
    expect(prDetailValue({ kind: 'heaviest', valueKg: 100, reps: null }, 'kg')).toBe('100 kg');
    expect(prDetailValue({ kind: 'e1rm', valueKg: 142.5, reps: null }, 'kg')).toBe('142.5 kg (est. 1RM)');
  });
});

import { describe, expect, it } from 'vitest';
import {
  completionFor,
  completionToUndo,
  doneTasks,
  dueChoiceOf,
  isDueOn,
  nextOccurrence,
  occurrenceOn,
  openTasks,
  rowToTask,
  taskDoneText,
  taskMeta,
  taskOpensScan,
  taskState,
  taskTodayFor,
  taskZoneFor,
  validateTask,
  type ClientTask,
} from '../../src/tasks/tasks';

const TODAY = '2026-11-21'; // a Saturday

const task = (over: Partial<ClientTask> = {}): ClientTask => ({
  id: over.id ?? 't1',
  clientId: 'c1',
  title: 'Send me a photo of your fridge',
  note: '',
  dueOn: null,
  repeat: 'none',
  kind: 'general',
  createdBy: 'coach',
  createdAt: '2026-11-10T10:00:00Z',
  completions: [],
  ...over,
});

describe('occurrences', () => {
  it('a daily task falls on every day from its start', () => {
    const t = task({ repeat: 'daily', dueOn: '2026-11-18' });
    expect(occurrenceOn(t, '2026-11-17')).toBeNull();
    expect(occurrenceOn(t, '2026-11-18')).toBe('2026-11-18');
    expect(occurrenceOn(t, TODAY)).toBe(TODAY);
    expect(nextOccurrence(t, TODAY)).toBe('2026-11-22');
    expect(nextOccurrence(t, '2026-11-01')).toBe('2026-11-18');
  });

  it('a weekly task falls every 7 days and holds for the week', () => {
    const t = task({ repeat: 'weekly', dueOn: '2026-11-16' }); // Monday
    expect(occurrenceOn(t, '2026-11-16')).toBe('2026-11-16');
    expect(occurrenceOn(t, TODAY)).toBe('2026-11-16');
    expect(occurrenceOn(t, '2026-11-23')).toBe('2026-11-23');
    expect(occurrenceOn(t, '2026-11-29')).toBe('2026-11-23');
    expect(nextOccurrence(t, TODAY)).toBe('2026-11-23');
  });

  it('crosses months and leap days', () => {
    const t = task({ repeat: 'weekly', dueOn: '2028-02-26' });
    expect(occurrenceOn(t, '2028-03-04')).toBe('2028-03-04');
    expect(occurrenceOn(t, '2028-03-03')).toBe('2028-02-26');
  });

  it('one-offs have no occurrences', () => {
    expect(occurrenceOn(task({ dueOn: TODAY }), TODAY)).toBeNull();
    expect(nextOccurrence(task({ dueOn: TODAY }), TODAY)).toBeNull();
  });

  it('knows the due days (for the 9 am reminder)', () => {
    expect(isDueOn(task({ dueOn: TODAY }), TODAY)).toBe(true);
    expect(isDueOn(task({ dueOn: '2026-11-22' }), TODAY)).toBe(false);
    expect(isDueOn(task(), TODAY)).toBe(false);
    expect(isDueOn(task({ repeat: 'daily', dueOn: '2026-11-01' }), TODAY)).toBe(true);
    expect(isDueOn(task({ repeat: 'weekly', dueOn: '2026-11-16' }), TODAY)).toBe(false);
    expect(isDueOn(task({ repeat: 'weekly', dueOn: '2026-11-14' }), TODAY)).toBe(true);
  });
});

describe('taskState', () => {
  it('one-offs: open, due today, overdue, done', () => {
    expect(taskState(task(), TODAY).status).toBe('open');
    expect(taskState(task({ dueOn: '2026-11-27' }), TODAY).status).toBe('open');
    expect(taskState(task({ dueOn: TODAY }), TODAY).status).toBe('due_today');
    expect(taskState(task({ dueOn: '2026-11-19' }), TODAY).status).toBe('overdue');
    const done = taskState(task({ dueOn: '2026-11-19', completions: [{ occurredOn: null, completedAt: '2026-11-20T09:00:00Z', completedBy: 'c1' }] }), TODAY);
    expect(done.status).toBe('done');
    expect(done.doneAt).toBe('2026-11-20T09:00:00Z');
  });

  it('daily tasks come back the next day', () => {
    const t = task({ repeat: 'daily', dueOn: '2026-11-18', completions: [{ occurredOn: TODAY, completedAt: '2026-11-21T08:00:00Z', completedBy: 'c1' }] });
    expect(taskState(t, TODAY).status).toBe('done');
    expect(taskState(t, '2026-11-22')).toMatchObject({ status: 'due_today', occurrence: '2026-11-22', doneAt: null });
  });

  it('repeating tasks are never overdue', () => {
    const t = task({ repeat: 'weekly', dueOn: '2026-11-16' });
    expect(taskState(t, TODAY)).toMatchObject({ status: 'open', occurrence: '2026-11-16' });
    expect(taskState(t, '2026-11-23').status).toBe('due_today');
  });

  it('a repeating task before its start is upcoming', () => {
    expect(taskState(task({ repeat: 'daily', dueOn: '2026-11-25' }), TODAY)).toMatchObject({ status: 'upcoming', occurrence: '2026-11-25' });
  });

  it('ignores completions for other occurrences or of the other kind', () => {
    const t = task({ repeat: 'daily', dueOn: '2026-11-18', completions: [{ occurredOn: null, completedAt: '2026-11-21T08:00:00Z', completedBy: 'c1' }, { occurredOn: '2026-11-20', completedAt: '2026-11-20T08:00:00Z', completedBy: 'c1' }] });
    expect(taskState(t, TODAY).status).toBe('due_today');
  });
});

describe('lists', () => {
  const tasks = [
    task({ id: 'nodate', createdAt: '2026-11-01T00:00:00Z' }),
    task({ id: 'later', dueOn: '2026-11-27' }),
    task({ id: 'walk', repeat: 'daily', dueOn: '2026-11-01' }),
    task({ id: 'overdue', dueOn: '2026-11-19' }),
    task({ id: 'older-overdue', dueOn: '2026-11-12' }),
    task({ id: 'soon', repeat: 'daily', dueOn: '2026-11-30' }),
    task({ id: 'done1', completions: [{ occurredOn: null, completedAt: '2026-11-18T20:14:00Z', completedBy: 'c1' }] }),
    task({ id: 'done2', completions: [{ occurredOn: null, completedAt: '2026-11-16T07:02:00Z', completedBy: 'c1' }] }),
  ];

  it('orders open tasks most urgent first and hides upcoming ones from the client', () => {
    expect(openTasks(tasks, TODAY).map((s) => s.task.id)).toEqual(['older-overdue', 'overdue', 'walk', 'later', 'nodate']);
    expect(openTasks(tasks, TODAY, { includeUpcoming: true }).map((s) => s.task.id)).toEqual(['older-overdue', 'overdue', 'walk', 'later', 'nodate', 'soon']);
  });

  it('orders done tasks newest first', () => {
    expect(doneTasks(tasks, TODAY).map((s) => s.task.id)).toEqual(['done1', 'done2']);
  });
});

describe('ticks and undo', () => {
  it('a one-off tick has no occurrence; a repeat tick is for the current one', () => {
    expect(completionFor(task({ dueOn: '2026-11-19' }), TODAY)).toEqual({ occurredOn: null });
    expect(completionFor(task({ repeat: 'weekly', dueOn: '2026-11-16' }), TODAY)).toEqual({ occurredOn: '2026-11-16' });
    expect(completionFor(task({ repeat: 'daily', dueOn: '2026-11-30' }), TODAY)).toBeNull();
  });

  it('nothing to tick once done; undo takes back that completion', () => {
    const t = task({ repeat: 'daily', dueOn: '2026-11-01', completions: [{ occurredOn: TODAY, completedAt: '2026-11-21T08:00:00Z', completedBy: 'c1' }] });
    expect(completionFor(t, TODAY)).toBeNull();
    expect(completionToUndo(t, TODAY)).toEqual({ occurredOn: TODAY });
    expect(completionToUndo(task(), TODAY)).toBeNull();
  });
});

describe('labels', () => {
  it('overdue is red, with an icon and the word, on the coach side only; the client sees a neutral "Past due"', () => {
    expect(taskMeta(taskState(task({ dueOn: '2026-11-19' }), TODAY), TODAY, 'coach')).toEqual({ icon: 'warning', text: 'Overdue · Thu 19 Nov', tone: 'overdue' });
    expect(taskMeta(taskState(task({ dueOn: '2026-11-19' }), TODAY), TODAY, 'client')).toEqual({ icon: 'calendar', text: 'Past due · Thu 19 Nov', tone: 'plain' });
  });

  it('due dates and repeats, for the coach and the client', () => {
    expect(taskMeta(taskState(task({ dueOn: '2026-11-27' }), TODAY), TODAY, 'coach')?.text).toBe('Due Fri 27 Nov');
    expect(taskMeta(taskState(task({ dueOn: TODAY }), TODAY), TODAY, 'client')?.text).toBe('Due today');
    expect(taskMeta(taskState(task(), TODAY), TODAY, 'coach')).toBeNull();
    const walk = taskState(task({ repeat: 'daily', dueOn: '2026-11-01' }), TODAY);
    expect(taskMeta(walk, TODAY, 'coach')).toEqual({ icon: 'repeat', text: 'Daily', tone: 'plain' });
    expect(taskMeta(walk, TODAY, 'client')?.text).toBe('Today · repeats daily');
    const weekly = taskState(task({ repeat: 'weekly', dueOn: '2026-11-16' }), TODAY);
    expect(taskMeta(weekly, TODAY, 'coach')?.text).toBe('Weekly · Mondays');
    expect(taskMeta(weekly, TODAY, 'client')?.text).toBe('Since Mon 16 Nov · repeats weekly');
    expect(taskMeta(taskState(task({ repeat: 'daily', dueOn: '2026-11-27' }), TODAY), TODAY, 'coach')?.text).toBe('Starts Fri 27 Nov · daily');
  });

  it('done text, with and without the time', () => {
    expect(taskDoneText('2026-11-18T20:14:00Z', TODAY, { withTime: true, timeZone: 'UTC' })).toBe('Done Wed 18 Nov, 8:14 pm');
    expect(taskDoneText('2026-11-16T07:02:00Z', TODAY, { withTime: false, timeZone: 'UTC' })).toBe('Done Mon 16 Nov');
    expect(taskDoneText('2026-11-21T07:02:00Z', TODAY, { withTime: false, timeZone: 'UTC' })).toBe('Done today');
  });
});

describe('validateTask', () => {
  const base = { title: 'Book a physio appointment', note: '', dueOn: null, repeat: 'none' };
  it('needs a task of up to 200 characters', () => {
    expect(validateTask({ ...base, title: '   ' }, TODAY)).toMatchObject({ ok: false, field: 'title' });
    expect(validateTask({ ...base, title: 'x'.repeat(201) }, TODAY)).toMatchObject({ ok: false, field: 'title' });
    expect(validateTask({ ...base, title: '  Book   a physio ' }, TODAY)).toMatchObject({ ok: true, value: { title: 'Book a physio' } });
  });

  it('checks the note, date and repeat', () => {
    expect(validateTask({ ...base, note: 'x'.repeat(1001) }, TODAY)).toMatchObject({ ok: false, field: 'note' });
    expect(validateTask({ ...base, dueOn: '2026-02-30' }, TODAY)).toMatchObject({ ok: false, field: 'dueOn' });
    expect(validateTask({ ...base, repeat: 'monthly' }, TODAY)).toMatchObject({ ok: false, field: 'repeat' });
  });

  it('a repeating task with no date starts today', () => {
    expect(validateTask({ ...base, repeat: 'daily' }, TODAY)).toMatchObject({ ok: true, value: { due_on: TODAY, repeat: 'daily' } });
    expect(validateTask({ ...base, dueOn: '2026-11-27' }, TODAY)).toMatchObject({ ok: true, value: { due_on: '2026-11-27', repeat: 'none' } });
  });

  it('maps a date to its chip', () => {
    expect(dueChoiceOf(null, TODAY)).toBe('none');
    expect(dueChoiceOf(TODAY, TODAY)).toBe('today');
    expect(dueChoiceOf('2026-11-22', TODAY)).toBe('tomorrow');
    expect(dueChoiceOf('2026-11-27', TODAY)).toBe('date');
  });
});

describe('rowToTask', () => {
  it('maps a row with its completions', () => {
    expect(
      rowToTask({
        id: 't', client_id: 'c', title: 'Walk', note: '', due_on: '2026-11-01', repeat: 'daily', created_by: 'k', created_at: '2026-11-01T00:00:00Z',
        client_task_completions: [{ occurred_on: '2026-11-02', completed_at: '2026-11-02T08:00:00Z', completed_by: 'c' }],
      }),
    ).toEqual({
      id: 't', clientId: 'c', title: 'Walk', note: '', dueOn: '2026-11-01', repeat: 'daily', kind: 'general', createdBy: 'k', createdAt: '2026-11-01T00:00:00Z',
      completions: [{ occurredOn: '2026-11-02', completedAt: '2026-11-02T08:00:00Z', completedBy: 'c' }],
    });
    expect(rowToTask({ id: 't', client_id: 'c', title: 'x', note: '', due_on: null, repeat: 'hourly', created_by: null, created_at: 'z', client_task_completions: null }).repeat).toBe('none');
  });

  it('reads the kind, and a row without one (or an unknown one) is a to-do', () => {
    const row = { id: 't', client_id: 'c', title: 'x', note: '', due_on: null, repeat: 'none', created_by: null, created_at: 'z', client_task_completions: null };
    expect(rowToTask({ ...row, kind: 'inbody_scan' }).kind).toBe('inbody_scan');
    expect(rowToTask(row).kind).toBe('general');
    expect(rowToTask({ ...row, kind: 'form' }).kind).toBe('general');
  });
});

describe('task kinds', () => {
  const base = { title: 'Get scanned', note: '', dueOn: null, repeat: 'none' };
  it('validateTask keeps the kind, defaults to a to-do and refuses unknown kinds', () => {
    expect(validateTask(base, TODAY)).toMatchObject({ ok: true, value: { kind: 'general' } });
    expect(validateTask({ ...base, kind: 'inbody_scan' }, TODAY)).toMatchObject({ ok: true, value: { kind: 'inbody_scan' } });
    expect(validateTask({ ...base, kind: 'form' }, TODAY)).toMatchObject({ ok: false, field: 'kind' });
  });

  it('only an InBody scan task opens the scan form', () => {
    expect(taskOpensScan(task({ kind: 'inbody_scan', title: 'Monthly check-in' }))).toBe(true);
    // The coach's Type decides, never the title: a to-do about an InBody appointment keeps its tick.
    for (const title of ['InBody scan', 'Book your InBody appointment', 'Bring your InBody sheet Thursday']) {
      expect(taskOpensScan(task({ title }))).toBe(false);
    }
  });
});

describe('the client\'s day on the coach\'s screen', () => {
  // 12:00 noon in Los Angeles on Sat 21 Nov is 01:30 on Sun 22 Nov in India.
  const now = new Date('2026-11-21T20:00:00Z');
  const LA = 'America/Los_Angeles';
  const INDIA = 'Asia/Kolkata';

  it('counts days in the client\'s zone, not the coach\'s', () => {
    expect(taskTodayFor(now, INDIA, LA)).toBe('2026-11-22');
    expect(taskTodayFor(now, LA, INDIA)).toBe('2026-11-21');
  });

  it('falls back to the coach\'s zone when the client\'s is unknown or UTC (the default)', () => {
    expect(taskZoneFor(null, LA)).toBe(LA);
    expect(taskZoneFor('UTC', LA)).toBe(LA);
    expect(taskZoneFor('Not/AZone', LA)).toBe(LA);
    expect(taskTodayFor(now, null, LA)).toBe('2026-11-21');
  });

  it('a task due Sat 21 Nov is already overdue for an Indian client while the LA coach is still on Saturday', () => {
    const t = task({ dueOn: '2026-11-21' });
    expect(taskState(t, taskTodayFor(now, null, LA)).status).toBe('due_today');
    expect(taskState(t, taskTodayFor(now, INDIA, LA)).status).toBe('overdue');
  });

  it('Mark done ticks the client\'s occurrence', () => {
    const walk = task({ repeat: 'daily', dueOn: '2026-11-01' });
    expect(completionFor(walk, taskTodayFor(now, INDIA, LA))).toEqual({ occurredOn: '2026-11-22' });
  });
});

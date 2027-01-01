import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadNotificationCount, loadNotifications, loadUnreadClientIds } from './coach-notifications';

type Row = Record<string, unknown>;

/** A tiny stand-in for the Supabase query builder: eq / is / in filters, order, limit, maybeSingle and counts. */
function fakeDb(tables: Record<string, Row[]>, rpcs: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const rpcArgs: unknown[] = [];
  const db = {
    rpc(fn: string, args?: unknown) {
      calls.push(fn);
      rpcArgs.push(args);
      return Promise.resolve({ data: rpcs[fn] ?? null, error: null });
    },
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let head = false;
      let count = false;
      let limit = Infinity;
      let single = false;
      const q = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          head = opts?.head === true;
          count = opts?.count === 'exact';
          return q;
        },
        eq(col: string, v: unknown) {
          rows = rows.filter((r) => r[col] === v);
          return q;
        },
        is(col: string, v: unknown) {
          rows = rows.filter((r) => r[col] === v);
          return q;
        },
        in(col: string, vs: unknown[]) {
          rows = rows.filter((r) => vs.includes(r[col]));
          return q;
        },
        order(col: string, o: { ascending: boolean }) {
          rows.sort((a, b) => (Date.parse(a[col] as string) - Date.parse(b[col] as string)) * (o.ascending ? 1 : -1));
          return q;
        },
        limit(n: number) {
          limit = n;
          return q;
        },
        maybeSingle() {
          single = true;
          return q;
        },
        then(resolve: (v: unknown) => unknown) {
          const data = rows.slice(0, limit);
          return Promise.resolve(
            resolve({ data: head ? null : single ? (data[0] ?? null) : data, count: count ? rows.length : null, error: null }),
          );
        },
      };
      return q;
    },
  };
  return Object.assign(db as unknown as SupabaseClient<Database>, { calls, rpcArgs });
}

const COACH = 'coach-1';
const MAYA = 'client-maya';
const WS = 'ws-1';
const HIPS = '11111111-1111-4111-8111-111111111111';
const GONE = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-02T12:00:00Z');

function db(notifications: Row[]) {
  return fakeDb({
    coach_notifications: notifications,
    profiles: [
      { id: COACH, units: 'lb', first_name: 'Cora', last_name: 'Lane' },
      { id: MAYA, first_name: 'Maya', last_name: 'Reyes' },
    ],
    custom_metrics: [{ id: HIPS, name: 'Hips', kind: 'length', unit_label: 'cm', min: 30, max: 250, decimals: 1, archived_at: null }],
  });
}

const line = (o: Partial<Row>): Row => ({
  id: crypto.randomUUID(),
  recipient_id: COACH,
  workspace_id: WS,
  client_id: MAYA,
  kind: 'metric_logged',
  metric_key: 'weight_kg',
  value: 80,
  created_at: '2026-12-02T10:00:00Z',
  read_at: null,
  ...o,
});

describe('loadNotifications', () => {
  it('builds "Maya logged Hips 38.2 in" for a coach in lb', async () => {
    const items = await loadNotifications(db([line({ id: 'n1', metric_key: `custom:${HIPS}`, value: 97.03 })]), COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items).toEqual([
      { id: 'n1', clientId: MAYA, clientFirstName: 'Maya', href: '/clients/client-maya/metrics', initials: 'MR', line: 'Maya logged Hips 38.2 in', when: '2 hours ago', unread: true },
    ]);
  });

  it('skips a line whose metric is unknown, and keeps the others newest first', async () => {
    const items = await loadNotifications(
      db([
        line({ id: 'gone', metric_key: `custom:${GONE}`, created_at: '2026-12-02T11:00:00Z' }),
        line({ id: 'odd', metric_key: 'not_a_metric', created_at: '2026-12-02T11:30:00Z' }),
        line({ id: 'w', kind: 'metric_changed', metric_key: 'weight_kg', value: 82.736, read_at: '2026-12-02T11:00:00Z' }),
      ]),
      COACH,
      WS,
      30,
      { now: NOW, timeZone: 'UTC' },
    );
    expect(items.map((i) => [i.id, i.line, i.unread])).toEqual([['w', 'Maya changed Weight to 182.4 lb', false]]);
  });

  it('builds a swap line from the planned workout and the one swapped to, leading to Training', async () => {
    const d = fakeDb({
      coach_notifications: [
        line({ id: 's1', kind: 'workout_swapped', metric_key: null, value: null, workout_id: 'w1', swap_name: 'Zone 2 Cardio' }),
        line({ id: 's2', kind: 'workout_swapped', metric_key: null, value: null, workout_id: null, swap_name: 'Zone 2 Cardio' }),
      ],
      profiles: [{ id: COACH, units: 'lb' }, { id: MAYA, first_name: 'Client', last_name: 'A' }],
      workouts: [{ id: 'w1', name: 'Upper B – Pull' }],
    });
    const items = await loadNotifications(d, COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items.map((i) => [i.id, i.line, i.href])).toEqual([['s1', 'Client swapped Upper B – Pull for Zone 2 Cardio', '/clients/client-maya/training']]);
  });

  it('builds an extra-workout-day line with the lower day and the logged workout, leading to Nutrition, with its actions', async () => {
    const d = fakeDb({
      coach_notifications: [
        line({ id: 'x1', kind: 'extra_workout_day', metric_key: null, value: null, log_id: 'l1', on_date: '2026-12-17' }),
        line({ id: 'x2', kind: 'extra_workout_day', metric_key: null, value: null, log_id: null, on_date: null }),
      ],
      profiles: [{ id: COACH, units: 'lb' }, { id: MAYA, first_name: 'Sam', last_name: 'B' }],
      workout_logs: [{ id: 'l1', workout_id: 'w1', name: 'Upper body' }],
    });
    const items = await loadNotifications(d, COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items.map((i) => [i.id, i.line, i.href])).toEqual([['x1', 'Sam trained on a lower day (Thu): Upper body', '/clients/client-maya/nutrition']]);
    expect(items[0]!.extraDay).toEqual({
      editHref: '/clients/client-maya/nutrition#week-plan',
      rescheduleHref: '/clients/client-maya/training',
    });
  });

  it('builds high-day moved and missed lines, and leaves out lines missing their dates', async () => {
    const hd = { metric_key: null, value: null, workout_id: 'w1' };
    const d = fakeDb({
      coach_notifications: [
        line({ id: 'h1', kind: 'high_day_moved', ...hd, on_date: '2026-12-16', from_date: '2026-12-14' }),
        line({ id: 'h2', kind: 'high_day_missed', ...hd, on_date: '2026-12-15' }),
        line({ id: 'h3', kind: 'high_day_moved', ...hd, on_date: '2026-12-16', from_date: null }),
        line({ id: 'h4', kind: 'high_day_missed', ...hd, on_date: null }),
      ],
      profiles: [{ id: COACH, units: 'lb' }, { id: MAYA, first_name: 'Sam', last_name: 'B' }],
    });
    const items = await loadNotifications(d, COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items.map((i) => [i.id, i.line, i.href])).toEqual([
      ['h1', 'Sam moved a higher day from Mon 14 Dec to Wed 16 Dec', '/clients/client-maya/nutrition'],
      ['h2', 'Sam had a higher day on Tue 15 Dec with nothing logged', '/clients/client-maya/nutrition'],
    ]);
  });

  it('shows a meal swap line that opens the Nutrition tab, and the badge count agrees with the list', async () => {
    const d = fakeDb({
      coach_notifications: [
        line({ id: 'm1', kind: 'meal_plan_swapped', metric_key: null, value: null, plan_choice_id: 'pc1', swap_name: 'Lunch: Chicken bowl' }),
      ],
      profiles: [{ id: COACH, units: 'lb' }, { id: MAYA, first_name: 'Client', last_name: 'A' }],
    });
    const items = await loadNotifications(d, COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items.map((i) => [i.id, i.line, i.href])).toEqual([['m1', 'Client swapped Lunch: Chicken bowl', '/clients/client-maya/nutrition']]);
    expect(await loadNotificationCount(d, COACH, WS)).toBe(items.filter((i) => i.unread).length);
  });

  it('shows food notes lines that open the Nutrition tab, and the badge counts them', async () => {
    const d = db([
      line({ id: 'f1', kind: 'food_notes_sent', metric_key: null, value: null, created_at: '2026-12-02T11:00:00Z' }),
      line({ id: 'f2', kind: 'food_notes_changed', metric_key: null, value: null }),
    ]);
    const items = await loadNotifications(d, COACH, WS, 30, { now: NOW, timeZone: 'UTC' });
    expect(items.map((i) => [i.id, i.line, i.href])).toEqual([
      ['f1', 'Maya sent food notes', '/clients/client-maya/nutrition'],
      ['f2', 'Maya changed their food notes', '/clients/client-maya/nutrition'],
    ]);
    expect(await loadNotificationCount(d, COACH, WS)).toBe(2);
  });

  it("only reads the coach's own lines, in the workspace they are working in", async () => {
    expect(await loadNotifications(db([line({ recipient_id: 'someone-else' }), line({ workspace_id: 'ws-other' })]), COACH, WS)).toEqual([]);
  });
});

describe('loadNotificationCount', () => {
  it("counts only this coach's unread lines in this workspace", async () => {
    const d = db([
      line({}),
      line({ client_id: 'client-leo' }),
      line({ client_id: 'client-ana', read_at: '2026-12-01T10:00:00Z' }),
      line({ workspace_id: 'ws-other', client_id: 'client-ola' }),
      line({ recipient_id: 'someone-else', client_id: 'client-zed' }),
    ]);
    expect(await loadNotificationCount(d, COACH, WS)).toBe(2);
  });

  it('counts only kinds the list can show, so the badge never counts a line nobody can see', async () => {
    const d = db([line({}), line({ kind: 'high_day_missed', client_id: 'a' }), line({ kind: 'some_future_kind', client_id: 'b' })]);
    expect(await loadNotificationCount(d, COACH, WS)).toBe(2);
  });
});

describe('loadUnreadClientIds', () => {
  it('asks the database for one id per client of the active workspace (no row cap on many unread lines)', async () => {
    const d = fakeDb({}, { unread_notification_client_ids: [MAYA, 'client-leo'] });
    expect([...(await loadUnreadClientIds(d, WS))].sort()).toEqual(['client-leo', MAYA]);
    expect(d.calls).toEqual(['unread_notification_client_ids']);
    expect(d.rpcArgs).toEqual([{ p_workspace: WS }]);
  });
});

import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadNotificationCount, loadNotifications, loadUnreadClientIds } from './data';

type Row = Record<string, unknown>;

/** A tiny stand-in for the Supabase query builder: eq / is / in filters, order, limit, maybeSingle and counts. */
function fakeDb(tables: Record<string, Row[]>) {
  const db = {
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
  return db as unknown as SupabaseClient<Database>;
}

const COACH = 'coach-1';
const MAYA = 'client-maya';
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
    const items = await loadNotifications(db([line({ id: 'n1', metric_key: `custom:${HIPS}`, value: 97.03 })]), COACH, 30, { now: NOW, timeZone: 'UTC' });
    expect(items).toEqual([
      { id: 'n1', clientId: MAYA, clientFirstName: 'Maya', initials: 'MR', line: 'Maya logged Hips 38.2 in', when: '2h ago', unread: true },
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
      30,
      { now: NOW, timeZone: 'UTC' },
    );
    expect(items.map((i) => [i.id, i.line, i.unread])).toEqual([['w', 'Maya changed Weight to 182.4 lb', false]]);
  });

  it('only reads the coach\'s own lines', async () => {
    expect(await loadNotifications(db([line({ recipient_id: 'someone-else' })]), COACH)).toEqual([]);
  });
});

describe('loadNotificationCount and loadUnreadClientIds', () => {
  it('count only unread lines of this coach, and the clients they are about', async () => {
    const d = db([
      line({}),
      line({ client_id: 'client-leo' }),
      line({ client_id: 'client-ana', read_at: '2026-12-01T10:00:00Z' }),
      line({ recipient_id: 'someone-else', client_id: 'client-zed' }),
    ]);
    expect(await loadNotificationCount(d, COACH)).toBe(2);
    expect([...(await loadUnreadClientIds(d, COACH))].sort()).toEqual(['client-leo', MAYA]);
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_CATALOGUE,
  CLIENT_TEXT,
  automationEntry,
  findClientForbiddenTopic,
  findInsightBannedWord,
} from '../../src';

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'))
  .join('\n');

/** The latest definition of a private function (the last `create function private.<name>` up to its `$$;`). */
function lastFn(name: string): string {
  const re = new RegExp(`create (?:or replace )?function private\\.${name}[\\s\\S]*?\\$\\$;`, 'gi');
  const all = sql.match(re) ?? [];
  return all[all.length - 1] ?? '';
}

const defaultsFn = lastFn('automation_defaults');
const defaultKeys = new Set([...defaultsFn.matchAll(/when '([a-z_0-9]+)' then/g)].map((m) => m[1] as string));
const specsJson = lastFn('automation_check_params').match(/v_specs constant jsonb := '(\{[\s\S]*?\n {2}\})'/)?.[1] ?? '{}';
const paramKeys = new Set(Object.keys(JSON.parse(specsJson) as Record<string, unknown>));

describe('catalogue parity with the migrations', () => {
  it('finds the database key lists', () => {
    expect(defaultKeys.size).toBeGreaterThan(0);
    expect(paramKeys.size).toBeGreaterThan(0);
  });
  it('every database key has a catalogue entry', () => {
    for (const k of [...defaultKeys, ...paramKeys]) expect(automationEntry(k), k).toBeTruthy();
  });
  it('every live entry exists in the database', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.status === 'live')) {
      expect(defaultKeys.has(e.key), `${e.key} defaults`).toBe(true);
      expect(paramKeys.has(e.key), `${e.key} params`).toBe(true);
    }
  });
  it('no entry marked planned or schedule is already in the database settings', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.status !== 'live')) {
      expect(defaultKeys.has(e.key), e.key).toBe(false);
    }
  });
  it('live defaults match the database defaults', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.status === 'live')) {
      const m = defaultsFn.match(new RegExp(`when '${e.key}' then '(\\{[^']*\\})'`));
      const db = JSON.parse(m?.[1] ?? '{}') as Record<string, unknown>;
      // Optional params (no default in the database, e.g. weekday) are left out of the comparison.
      const mine = Object.fromEntries(
        Object.entries(e.params)
          .filter(([, p]) => !('optional' in p && p.optional))
          .map(([k, p]) => [k, p.default]),
      );
      // The database stores an unused push flag for the coach-only energy keys; the catalogue offers no push for them.
      if (e.audience === 'coach' && !e.pushAllowed) delete db.push;
      expect(mine, e.key).toEqual(db);
    }
  });
  it('defaultOn matches the database: I1 keys start off, energy keys start on', () => {
    const i1Src = readFileSync(join(MIGRATIONS, '20261219100000_i1_insights.sql'), 'utf8');
    const list = i1Src.match(/unnest\(array\[([^\]]*)\]\) k/)?.[1] ?? '';
    const i1 = [...list.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1] as string);
    expect(i1.length).toBe(11);
    for (const k of i1) expect(automationEntry(k)?.defaultOn, k).toBe(false);
    for (const k of ['extra_workout_day', 'high_day_moved', 'high_day_missed']) {
      expect(sql, k).toContain(`'${k}'`);
      expect(automationEntry(k)?.defaultOn, k).toBe(true);
    }
  });
  it('live int bounds match the database bounds', () => {
    const specs = JSON.parse(specsJson) as Record<string, Record<string, unknown>>;
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.status === 'live')) {
      for (const [name, p] of Object.entries(e.params)) {
        const s = specs[e.key]?.[name];
        expect(s, `${e.key}.${name}`).toBeDefined();
        if (p.type === 'int') expect(s).toEqual([p.min, p.max]);
        if (p.type === 'bool') expect(s).toBe('bool');
      }
    }
  });
});

describe('catalogue shape', () => {
  it('has unique keys', () => {
    const keys = AUTOMATION_CATALOGUE.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('groups follow the audience', () => {
    for (const e of AUTOMATION_CATALOGUE) {
      expect(e.group).toBe(e.audience === 'client' ? 'Client messages' : 'Coach alerts');
    }
  });
  it('defaults sit inside their bounds and push is a param only where allowed', () => {
    for (const e of AUTOMATION_CATALOGUE) {
      for (const [name, p] of Object.entries(e.params)) {
        if (p.type === 'int') {
          expect(p.default, `${e.key}.${name}`).toBeGreaterThanOrEqual(p.min);
          expect(p.default, `${e.key}.${name}`).toBeLessThanOrEqual(p.max);
        }
        if (p.type === 'enum') expect(p.options).toContain(p.default);
      }
      if ('push' in e.params) expect(e.pushAllowed, e.key).toBe(true);
      // Coach alerts never push, so none carries a push param: pushAllowed === ('push' in params).
      if (e.audience === 'coach') expect(e.pushAllowed, e.key).toBe('push' in e.params);
      if (e.audience === 'coach') expect(e.pushAllowed, e.key).toBe(false);
    }
  });
  it('coach-written entries start off', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.requiresCoachWording)) expect(e.defaultOn, e.key).toBe(false);
  });
  it('covers the landmark keys', () => {
    for (const k of [
      'welcome',
      'meals_quiet',
      'milestone_first_workout',
      'milestone_week_one',
      'milestone_day_30',
      'milestone_workouts',
      'milestone_streak',
      'milestone_pr',
    ]) {
      expect(automationEntry(k), k).toBeTruthy();
    }
    expect(automationEntry('checkin')?.params.every_weeks).toMatchObject({ min: 1, max: 4, default: 2 });
  });
  it('reminder keys are live (P3 migration 20261219400000) with its defaults and bounds', () => {
    const meal = automationEntry('meal_slot_reminder');
    const workout = automationEntry('workout_day_reminder');
    for (const e of [meal, workout]) {
      expect(e?.audience).toBe('client');
      expect(e?.status).toBe('live');
      expect(e?.defaultOn).toBe(false);
      // The database check accepts no push flag for these keys (the tick sends them in P4).
      expect(e?.pushAllowed).toBe(false);
      expect(e?.params.push).toBeUndefined();
      expect(e?.params.send_minute).toMatchObject({ type: 'int', min: 360, max: 1260, default: 540 });
    }
    expect(meal?.params.slot).toMatchObject({ type: 'int', min: 1, max: 4, default: 1 });
    expect(meal?.params.weekday).toMatchObject({ type: 'int', min: 1, max: 7, optional: true });
  });
  it('flags energy keys as live (E3 and E6 are in the database)', () => {
    for (const k of ['extra_workout_day', 'high_day_moved', 'high_day_missed']) {
      const e = automationEntry(k);
      expect(e?.status, k).toBe('live');
      expect(e?.since, k).toMatch(/^e[36]$/);
    }
  });
});

describe('built-in wording', () => {
  const variants = AUTOMATION_CATALOGUE.flatMap((e) => e.variants.map((v, i) => ({ e, v, i })));
  it('every client message without coach wording ships built-in text', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.audience === 'client' && !x.requiresCoachWording)) {
      expect(e.variants.length, e.key).toBeGreaterThanOrEqual(1);
    }
  });
  it.each(variants.map((x) => [`${x.e.key}#${x.i}`, x.e, x.v] as const))('%s is within limits and clean', (_n, e, v) => {
    const text = `${v.title} ${v.body}`;
    expect(v.title.length).toBeLessThanOrEqual(60);
    expect(v.body.length).toBeLessThanOrEqual(280);
    expect(findInsightBannedWord(text)).toBeNull();
    if (e.audience === 'client') expect(findClientForbiddenTopic(text)).toBeNull();
    for (const m of text.matchAll(/\{(\w+)\}/g)) expect(e.slots, `${e.key} slot ${m[1]}`).toContain(m[1]);
  });
  it('client slots never carry numbers or health data', () => {
    for (const e of AUTOMATION_CATALOGUE.filter((x) => x.audience === 'client')) {
      for (const s of e.slots) expect(['first_name', 'coach_first_name', 'workout', 'exercise']).toContain(s);
    }
  });
  it('first variant of an existing key equals the text the database sends', () => {
    const same = (k: string, t: { title: string; body: string }) =>
      expect(automationEntry(k)?.variants[0]).toEqual({ title: t.title, body: t.body });
    same('missed_session', CLIENT_TEXT.session_waiting);
    same('quiet_week', CLIENT_TEXT.quiet_week);
    same('rescan', CLIENT_TEXT.rescan);
    same('checkin_reminder', CLIENT_TEXT.checkin_reminder);
  });
});

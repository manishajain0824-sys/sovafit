import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_TEXT } from '@caltracker/shared';
import {
  AUTOMATIONS,
  WORDING_BODY_MAX,
  WORDING_TITLE_MAX,
  builtInText,
  cleanParams,
  historyLine,
  nextRunText,
  pickClientZone,
  validateAutomationWording,
} from './automations';

const MIG = join(__dirname, '../../../../supabase/migrations');
const SQL = readFileSync(join(MIG, readdirSync(MIG).filter((f) => f.includes('_a1_automations')).sort().at(-1)!), 'utf8');

describe('catalogue matches the database', () => {
  it('has the same keys, bounds and defaults as private.automation_check_params / automation_defaults', () => {
    const specs = JSON.parse(/v_specs constant jsonb := '(\{[\s\S]*?\n {2}\})'/.exec(SQL)![1]!) as Record<string, Record<string, [number, number] | 'bool'>>;
    const defaults: Record<string, Record<string, number | boolean>> = {};
    const fn = /function private\.automation_defaults[\s\S]*?\$\$;/.exec(SQL)![0];
    for (const m of fn.matchAll(/when '(\w+)' then '(\{[^']*\})'::jsonb/g)) {
      if (m[1]! in specs) defaults[m[1]!] = JSON.parse(m[2]!) as Record<string, number | boolean>;
    }
    expect(AUTOMATIONS.map((a) => a.key).sort()).toEqual(Object.keys(specs).sort());
    for (const a of AUTOMATIONS) {
      const spec = specs[a.key]!;
      const fields = Object.fromEntries(a.fields.map((f) => [f.id, f.kind === 'toggle' ? 'bool' : [f.min, f.max]]));
      expect(fields).toEqual(spec);
      for (const f of a.fields) expect(defaults[a.key]?.[f.id]).toBe(f.default);
    }
  });
  it('built-in client text equals the SQL text and passes the wording rules', () => {
    for (const a of AUTOMATIONS) {
      const t = builtInText(a.key);
      expect(t.title.length).toBeLessThanOrEqual(WORDING_TITLE_MAX);
      expect(SQL).toContain(t.title.replaceAll("'", "''"));
    }
    expect(builtInText('quiet_week').body).toBe(CLIENT_TEXT.quiet_week.body);
  });
});

describe('validateAutomationWording', () => {
  it('accepts a friendly line', () => {
    expect(validateAutomationWording({ title: 'Hi there', body: 'Want to move it?' })).toBeNull();
  });
  it('names a banned word (shared catalogue)', () => {
    expect(validateAutomationWording({ title: 'Hi', body: 'Do not be lazy today' })).toEqual({ issue: 'banned', word: 'lazy' });
    expect(validateAutomationWording({ title: 'Cheat day', body: 'ok' })).toEqual({ issue: 'banned', word: 'cheat' });
  });
  it('catches other word forms and the medical words', () => {
    for (const w of ['earned', 'punished', 'diets', 'fail', 'failing', 'diagnose', 'cured', 'treating']) {
      expect(validateAutomationWording({ title: 'Hi', body: `A ${w} thing` })?.issue).toBe('banned');
    }
  });
  it('refuses client topics', () => {
    expect(validateAutomationWording({ title: 'Hi', body: 'You missed it' })).toEqual({ issue: 'topic', word: 'missed' });
  });
  it('needs both lines and a sane length', () => {
    expect(validateAutomationWording({ title: ' ', body: 'x' })).toEqual({ issue: 'empty_title' });
    expect(validateAutomationWording({ title: 'x', body: '' })).toEqual({ issue: 'empty_body' });
    expect(validateAutomationWording({ title: 'x'.repeat(WORDING_TITLE_MAX + 1), body: 'x' })).toEqual({ issue: 'title_long' });
    expect(validateAutomationWording({ title: 'x', body: 'x'.repeat(WORDING_BODY_MAX + 1) })).toEqual({ issue: 'body_long' });
  });
});

describe('cleanParams', () => {
  it('fills defaults and keeps in-range numbers', () => {
    expect(cleanParams('quiet_week', { days: 7 })).toEqual({ days: 7, push: false });
    expect(cleanParams('checkin_reminder', {})).toEqual({ delay_hours: 24 });
  });
  it('returns null for out-of-range, fractional or unknown input', () => {
    expect(cleanParams('quiet_week', { days: 2 })).toBeNull();
    expect(cleanParams('quiet_week', { days: 15 })).toBeNull();
    expect(cleanParams('quiet_week', { days: 4.5 })).toBeNull();
    expect(cleanParams('rescan', { weeks: 4, push: 'yes' })).toBeNull();
    expect(cleanParams('rescan', { nope: 1 })).toBeNull();
    expect(cleanParams('bogus', {})).toBeNull();
  });
});

describe('historyLine', () => {
  it.each([
    ['triggered', null, 'Triggered'],
    ['done', null, 'Sent'],
    ['delivered', null, 'Delivered'],
    ['cancelled', 'submitted', 'Cancelled: they already sent it'],
    ['skipped', 'quiet_hours', 'Not sent: quiet hours (9 pm to 8 am)'],
    ['skipped', 'cap', 'Not sent: daily or weekly limit reached'],
    ['skipped', 'paused', 'Not sent: client is paused'],
  ])('%s/%s', (status, reason, text) => {
    expect(historyLine(status, reason)).toBe(text);
  });
});

describe('nextRunText', () => {
  it('says when it next runs in the client zone', () => {
    expect(nextRunText('2026-12-21T09:00:00Z', 'UTC')).toMatch(/Mon.*21.*9:00/);
  });
  it('is empty when off', () => {
    expect(nextRunText(null, 'UTC')).toBe('');
  });
});

describe('pickClientZone (as client_zone() in the database)', () => {
  const ok = (z: string | null) => z;
  it('uses the client zone, but UTC means unset', () => {
    expect(pickClientZone('Europe/London', ['Asia/Tokyo'], [])).toBe('Europe/London');
    expect(pickClientZone('UTC', ['Asia/Tokyo'], ['Europe/Paris'])).toBe('Asia/Tokyo');
    expect(pickClientZone(null, ['UTC'], ['Europe/Paris'])).toBe('Europe/Paris');
  });
  it('skips unknown zones and ends with null', () => {
    expect(pickClientZone('Nope/Zone', [ok('UTC')], ['Bad'])).toBeNull();
    expect(pickClientZone(null, [], [])).toBeNull();
  });
});

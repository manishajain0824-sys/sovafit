import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUSH_TYPES } from '../../src/index';

// push_outbox.type and notification_prefs.disabled are checked against fixed lists in SQL. They must match PUSH_TYPES:
// a new push type needs a migration that drops and re-adds both checks. This reads the newest migration that sets
// each one (migrations apply in file-name order, so the last definition wins).
const DIR = fileURLToPath(new URL('../../../../supabase/migrations/', import.meta.url));
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const idsIn = (list: string) => [...list.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);

function newestList(pattern: RegExp): { file: string; ids: string[] } {
  for (const file of [...files].reverse()) {
    const matches = [...readFileSync(DIR + file, 'utf8').matchAll(pattern)];
    const last = matches.at(-1);
    if (last) return { file, ids: idsIn(last[1]!) };
  }
  throw new Error(`no migration matches ${pattern}`);
}

// Types the database already allows (A1 automations, #442) whose TS side lands with #453. Once PUSH_TYPES has them,
// this list can be emptied; the checks below pass either way, since they compare sets.
const SQL_ONLY = ['checkin_sent', 'checkin_reminder', 'nudge'] as const;
const union = (...lists: ReadonlyArray<readonly string[]>) => [...new Set(lists.flat())].sort();

describe('push type lists in SQL', () => {
  it('push_outbox.type lists every server type, plus the admin test push', () => {
    const { ids } = newestList(/add constraint push_outbox_type_check check \(type in \(([^)]*)\)\)/g);
    const server = PUSH_TYPES.filter((t) => t !== 'still_training');
    expect(union(ids)).toEqual(union(server, ['test'], SQL_ONLY));
    expect(ids).toEqual(expect.arrayContaining(['group_message', ...SQL_ONLY]));
  });

  it('notification_prefs.disabled allows exactly PUSH_TYPES', () => {
    const { ids } = newestList(/add constraint notification_prefs_disabled_check check \(disabled <@ array\[([^\]]*)\]/g);
    expect(union(ids)).toEqual(union(PUSH_TYPES, SQL_ONLY));
    expect(ids).toEqual(expect.arrayContaining(['group_message', ...SQL_ONLY]));
  });
});

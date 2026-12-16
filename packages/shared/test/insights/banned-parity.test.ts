import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_FORBIDDEN_TOPICS, INSIGHT_BANNED_WORDS } from '../../src/insights/wording';

// Parity: the database refuses coach-edited automation wording with its own copy of the banned words and client topics
// (private.automation_check_wording). It must stay equal to the shared lists the web editor checks as you type, or the
// editor would accept a line the database then refuses (or the reverse).

const DIR = join(__dirname, '../../../../supabase/migrations');
const FILE = readdirSync(DIR).filter((f) => f.includes('_a1_automations')).sort().at(-1)!;
const SQL = readFileSync(join(DIR, FILE), 'utf8');

function sqlList(name: string): string[] {
  const m = new RegExp(`${name}\\s+constant text\\[\\]\\s*:=\\s*array\\[([^\\]]*)\\]`).exec(SQL);
  if (!m) throw new Error(`${name} not found in ${FILE}`);
  return [...m[1]!.matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1]!.replaceAll("''", "'"));
}

describe('banned-word parity: SQL = shared', () => {
  it('finds the migration', () => {
    expect(FILE).toMatch(/a1_automations/);
  });
  it('the SQL banned list equals INSIGHT_BANNED_WORDS', () => {
    expect([...sqlList('v_banned')].sort()).toEqual([...INSIGHT_BANNED_WORDS].sort());
  });
  it('the SQL client-topic list equals CLIENT_FORBIDDEN_TOPICS', () => {
    expect([...sqlList('v_topics')].sort()).toEqual([...CLIENT_FORBIDDEN_TOPICS].sort());
  });
});

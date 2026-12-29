import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRIVACY_LAST_UPDATED } from '../../(legal)/last-updated';

// What the privacy policy promises about chat messages, held against the database code that keeps the promise.
const read = (...path: string[]) => readFileSync(join(import.meta.dirname, ...path), 'utf8');
const oneLine = (text: string) => text.replace(/\s+/g, ' ');
const source = read('page.tsx');
const page = oneLine(source);
const older = oneLine(read('../../(legal)/privacy/page.tsx'));
const item = (title: string) => {
  const from = page.indexOf(`<b>${title}:</b>`);
  expect(from, title).toBeGreaterThan(-1);
  return page.slice(from, page.indexOf('</li>', from));
};

const migrations = join(import.meta.dirname, '../../../../../../supabase/migrations');
/** The distinct day counts in the newest version of a database function. */
const daysIn = (name: string) => {
  const start = new RegExp(`create (or replace )?function private\\.${name}\\(`);
  const newest = readdirSync(migrations)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(migrations, f), 'utf8'))
    .filter((sql) => start.test(sql))
    .at(-1);
  if (!newest) throw new Error(`No migration defines private.${name}`);
  const from = newest.search(start);
  const body = newest.slice(from, newest.indexOf('\n$$;', from));
  return [...new Set([...body.matchAll(/interval '(\d+) days'/g)].map((m) => Number(m[1])))];
};

describe('privacy policy: chat messages', () => {
  it('gives group photos the days the database gives them', () => {
    const [days, ...others] = daysIn('group_photo_expire');
    expect(others).toEqual([]);
    expect(item('Photos in group chats')).toContain(`${days} days, then deleted`);
  });

  it('says what other clients see, on both pages', () => {
    for (const text of [page, older]) {
      expect(text).toContain('anything you switch on for your profile card');
      expect(text).toContain('see your first name and photo, even if you never write');
      expect(text).toContain('Those messages stay in the chat after you leave it');
    }
  });

  it('says a report keeps a copy of the words', () => {
    expect(item('Reports')).toContain('The copy stays even if the post, comment or message is removed');
  });

  it('says deleted messages and photos stay in backups for a while', () => {
    expect(item('Backups')).toContain('a deleted account, message, post or photo can remain in a backup');
    expect(item('Backups')).toContain('deleted after that backup was made could come back');
  });

  it('shows the date both privacy pages share', () => {
    expect(source).toContain('updated={PRIVACY_LAST_UPDATED}');
    expect(PRIVACY_LAST_UPDATED).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  });
});

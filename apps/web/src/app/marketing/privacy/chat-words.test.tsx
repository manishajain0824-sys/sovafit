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
const startOf = (name: string) => new RegExp(`create (or replace )?function private\\.${name}\\(`);
const newestWith = (name: string) =>
  readdirSync(migrations)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(migrations, f), 'utf8'))
    .filter((sql) => startOf(name).test(sql))
    .at(-1);
/** The distinct day counts in the newest version of a database function. */
const daysIn = (name: string) => {
  const start = startOf(name);
  const newest = newestWith(name);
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

  it('says a community report keeps a copy of the words', () => {
    expect(item('A reported community post or comment')).toContain('The copy stays even if the post or comment is removed');
  });

  it('says a deleted message goes right away, and what stays', () => {
    const text = item('A message you delete');
    expect(text).toContain('erased from the chat right away');
    expect(text).toContain('still shows that you deleted a message');
    expect(text).toContain('a notification already on a phone can’t be taken back');
  });

  it('says how long the words from before an edit are kept, who can read them, and that private chats keep none', () => {
    const text = item('A message you edit in a group chat');
    expect(text).toContain('kept for 30 days');
    expect(text).toContain('Only your coach can read them, and only if a client in the group reports the message');
    expect(text).toContain('In the chat with only your coach, earlier words are not kept');
  });

  it('says what a reported message keeps, for how long, and what is left after that', () => {
    const text = item('A reported group message');
    expect(text).toContain('for 90 days after the last one is closed, even if the message is deleted');
    expect(text).toContain('we keep only who wrote the message, how many photos it had, who reported it');
    expect(text).toContain('who closed the report');
    expect(text).toContain('the person who made that report deletes their account');
  });

  // Fails until the group delete migration is on this branch: this text must not ship without it.
  it('gives edited and reported words the days the database gives them', () => {
    expect(daysIn('group_words_expire')).toEqual([30]);
    expect(daysIn('chat_report_holds')).toEqual([90]);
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

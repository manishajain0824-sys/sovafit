import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// What the privacy policy promises about chat messages. The periods are the ones the database keeps to
// (private.group_photo_expire: the 90 days of group photos): change both together.
const page = readFileSync(join(import.meta.dirname, 'page.tsx'), 'utf8').replace(/\s+/g, ' ');
const older = readFileSync(join(import.meta.dirname, '../../(legal)/privacy/page.tsx'), 'utf8').replace(/\s+/g, ' ');
const item = (title: string) => {
  const from = page.indexOf(`<b>${title}:</b>`);
  expect(from, title).toBeGreaterThan(-1);
  return page.slice(from, page.indexOf('</li>', from));
};

describe('privacy policy: chat messages', () => {
  it('says group photos are deleted after 90 days', () => {
    expect(item('Photos in group chats')).toContain('90 days, then deleted');
  });

  it('says other clients see what you write in group chats, on both pages', () => {
    for (const text of [page, older]) expect(text).toContain('group chats you are both in');
  });
});

import { describe, expect, it } from 'vitest';
import {
  highlightParts,
  likePattern,
  mediaCountLabel,
  mediaPhotos,
  mediaSections,
  photoTimeLabel,
  resultCountLabel,
  resultDateLabel,
  searchSnippet,
  searchTerm,
  shownInSearch,
} from '../../src/messages/search';

const TZ = 'Europe/London';
const NOW = '2026-12-30T12:00:00Z';

describe('chat search: the words asked for', () => {
  it('trims and squeezes spaces; under two letters asks nothing', () => {
    expect(searchTerm('  squat   rack ')).toBe('squat rack');
    expect(searchTerm('a')).toBeNull();
    expect(searchTerm('   ')).toBeNull();
    expect(searchTerm('ab')).toBe('ab');
  });

  it('matches the words anywhere, with the database wildcards taken literally', () => {
    expect(likePattern('rack')).toBe('%rack%');
    expect(likePattern('50%')).toBe('%50\\%%');
    expect(likePattern('a_b')).toBe('%a\\_b%');
    expect(likePattern('c:\\x')).toBe('%c:\\\\x%');
    // PostgREST reads * as %: it becomes one any-letter instead of "everything".
    expect(likePattern('a*b')).toBe('%a_b%');
  });
});

describe('chat search: highlighting', () => {
  it('marks every match, whatever the case', () => {
    expect(highlightParts('Rack 2 or the rack?', 'rack')).toEqual([
      { text: 'Rack', hit: true },
      { text: ' 2 or the ', hit: false },
      { text: 'rack', hit: true },
      { text: '?', hit: false },
    ]);
  });

  it('gives the plain text back when nothing matches or nothing is asked', () => {
    expect(highlightParts('Leg day', 'rack')).toEqual([{ text: 'Leg day', hit: false }]);
    expect(highlightParts('Leg day', '')).toEqual([{ text: 'Leg day', hit: false }]);
  });

  it('starts a long message near its first match', () => {
    const body = `${'word '.repeat(30)}the squat rack is free`;
    const s = searchSnippet(body, 'rack');
    expect(s.startsWith('…')).toBe(true);
    expect(s).toContain('squat rack is free');
    expect(s.length).toBeLessThan(body.length);
    expect(searchSnippet('Is the squat rack free at 6?', 'rack')).toBe('Is the squat rack free at 6?');
    expect(searchSnippet('Line one\nline two rack', 'rack')).toBe('Line one line two rack');
  });
});

describe('chat search: what may be shown', () => {
  it('never a deleted message, never an expired photo', () => {
    expect(shownInSearch({ deleted_at: null })).toBe(true);
    expect(shownInSearch({ deleted_at: '2026-12-01T00:00:00Z' })).toBe(false);
    expect(shownInSearch({ deleted_at: null, images_expired_at: '2026-12-01T00:00:00Z' })).toBe(true);
  });

  it('lists each photo once, newest message first, without deleted or expired ones', () => {
    const rows = [
      { id: 'm3', sender_id: 'u1', body: 'Last week’s crew', created_at: '2026-12-12T17:36:00Z', image_paths: ['w/g/u1/a.webp', 'w/g/u1/b.webp'], deleted_at: null },
      { id: 'm2', sender_id: 'u2', body: '', created_at: '2026-12-11T10:00:00Z', image_paths: ['w/g/u2/c.webp'], deleted_at: '2026-12-11T11:00:00Z' },
      { id: 'm1', sender_id: 'u2', body: '', created_at: '2026-11-11T10:00:00Z', image_paths: ['w/g/u2/d.webp'], deleted_at: null, images_expired_at: '2026-12-01T00:00:00Z' },
      { id: 'm0', sender_id: 'u2', body: 'Hi', created_at: '2026-11-10T10:00:00Z', image_paths: [], deleted_at: null },
    ];
    expect(mediaPhotos(rows)).toEqual([
      { key: 'm3:0', messageId: 'm3', path: 'w/g/u1/a.webp', thumbPath: 'w/g/u1/a-thumb.webp', senderId: 'u1', caption: 'Last week’s crew', createdAt: '2026-12-12T17:36:00Z' },
      { key: 'm3:1', messageId: 'm3', path: 'w/g/u1/b.webp', thumbPath: 'w/g/u1/b-thumb.webp', senderId: 'u1', caption: 'Last week’s crew', createdAt: '2026-12-12T17:36:00Z' },
    ]);
  });
});

describe('chat search: dates and counts', () => {
  it('dates a result like the drawing: Today, a weekday this week, then the day and month', () => {
    expect(resultDateLabel('2026-12-30T09:00:00Z', NOW, TZ)).toBe('Today');
    expect(resultDateLabel('2026-12-28T09:00:00Z', NOW, TZ)).toBe('Mon');
    expect(resultDateLabel('2026-12-12T09:00:00Z', NOW, TZ)).toBe('12 Dec');
    expect(resultDateLabel('2025-12-12T09:00:00Z', NOW, TZ)).toBe('12 Dec 2025');
  });

  it('uses the day where the person is', () => {
    // 23:30 on the 29th in London is already the 30th in Kolkata.
    expect(resultDateLabel('2026-12-29T23:30:00Z', NOW, 'Asia/Kolkata')).toBe('Today');
    expect(resultDateLabel('2026-12-29T23:30:00Z', NOW, TZ)).toBe('Tue');
  });

  it('groups photos by month, this month first', () => {
    const at = (createdAt: string) => ({ key: createdAt, createdAt });
    const sections = mediaSections([at('2026-12-20T10:00:00Z'), at('2026-12-01T10:00:00Z'), at('2026-11-30T10:00:00Z'), at('2025-12-20T10:00:00Z')], NOW, TZ);
    expect(sections.map((s) => [s.title, s.items.length])).toEqual([
      ['This month', 2],
      ['November', 1],
      ['December 2025', 1],
    ]);
  });

  it('names months, not "this month", when told to (the coach chat drawing)', () => {
    const sections = mediaSections([{ key: 'a', createdAt: '2026-12-20T10:00:00Z' }], NOW, TZ, { thisMonth: false });
    expect(sections[0]?.title).toBe('December');
  });

  it('heads an opened photo with its day and time', () => {
    expect(photoTimeLabel('2026-12-12T17:36:00Z', TZ)).toBe('12 Dec, 5:36 pm');
  });

  it('counts results and photos', () => {
    expect(resultCountLabel(1, false)).toBe('1 message');
    expect(resultCountLabel(3, false)).toBe('3 messages');
    expect(resultCountLabel(30, true)).toBe('30+ messages');
    expect(mediaCountLabel(0, false)).toBe('');
    expect(mediaCountLabel(24, false)).toBe('24');
    expect(mediaCountLabel(500, true)).toBe('500+');
  });
});

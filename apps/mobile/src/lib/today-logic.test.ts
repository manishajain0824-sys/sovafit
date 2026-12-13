import { describe, expect, it } from 'vitest';
import { STICKERS } from '@caltracker/shared';
import type { FeedPost } from './community-api';
import {
  greeting,
  headerDate,
  postPreview,
  zooHref,
  zooSummary,
} from './today-logic';

describe('header', () => {
  it('reads the phone’s date in full', () => {
    expect(headerDate('2026-11-07')).toBe('Saturday, 7 November');
    expect(headerDate('2026-11-08')).toBe('Sunday, 8 November');
    expect(headerDate('2027-01-01')).toBe('Friday, 1 January');
  });

  it('greets by first name, or plainly while it isn’t known', () => {
    expect(greeting('Pat')).toBe('Hi Pat');
    expect(greeting('  Mary Ann ')).toBe('Hi Mary');
    expect(greeting(null)).toBe('Hi there');
    expect(greeting(' ')).toBe('Hi there');
  });
});

describe('community', () => {
  const post = (over: Partial<FeedPost>): FeedPost => ({
    id: 'p1',
    authorId: 'coach',
    authorName: 'Smoke Coach',
    authorAvatarPath: null,
    body: 'Happy Diwali',
    card: null,
    createdAt: '2026-11-06T10:00:00Z',
    pinnedAt: null,
    pinnedBy: null,
    images: [],
    reactions: [],
    commentCount: 0,
    recentComments: [],
    ...over,
  });
  const ctx = { me: 'me', coaches: new Set(['coach']), units: 'lb' as const };

  it('names the author (marking the coach and me) with the words, and nothing else', () => {
    expect(postPreview(post({ commentCount: 1 }), ctx)).toEqual({ author: 'Smoke Coach · Coach', snippet: 'Happy Diwali' });
    expect(postPreview(post({ authorId: 'me' }), ctx)).toEqual({ author: 'You', snippet: 'Happy Diwali' });
    expect(postPreview(post({ authorId: 'vk', authorName: 'VK' }), ctx)).toEqual({ author: 'VK', snippet: 'Happy Diwali' });
  });

  it('describes a shared card without words', () => {
    const lion = STICKERS.find((s) => s.kind === 'ladder')!.key;
    const p = postPreview(
      post({
        body: '',
        card: { kind: 'workout', logId: 'l', workoutName: 'Lower Body', finishedAt: null, exerciseCount: 4, setCount: 12, stickerKey: lion, multiple: 3, shiny: false },
      }),
      ctx,
    );
    // An older card (no volume stored): the label and the workout's name.
    expect(p.snippet).toBe('Workout done · Lower Body');
  });

  it('says a photo-only post was a photo', () => {
    expect(postPreview(post({ body: '', images: [{ id: 'i', path: 'a.webp', thumbPath: 'a-thumb.webp', width: 1, height: 1 }] }), ctx).snippet).toBe('Shared a photo');
  });

  it('reads a sticker post like the feed’s sticker card, not the workout sentence', () => {
    const pb = STICKERS.find((s) => s.requirement?.kind === 'prs' && s.requirement.value === 10)!;
    const card = { kind: 'workout' as const, logId: 'l', workoutName: 'Upper', finishedAt: null, exerciseCount: 5, setCount: 20, stickerKey: pb.key, multiple: 1, shiny: false, volumeKg: 4490, firstEarn: true };
    const p = postPreview(post({ body: '', authorId: 'vk', authorName: 'Vaishali Kohli', card }), ctx);
    expect(p.snippet).toContain('Vaishali');
    expect(p.snippet).toContain('10 personal bests');
    expect(p.snippet).not.toContain('lifted');
  });

  it('uses the card sentence, about the poster, when the card has one', () => {
    const card = { kind: 'workout' as const, logId: 'l', workoutName: 'VK Upper', finishedAt: null, exerciseCount: 11, setCount: 10, stickerKey: 'cow', multiple: 1, shiny: false, volumeKg: 698.53 };
    expect(postPreview(post({ body: '', authorId: 'vk', authorName: 'Vera Kapoor', card }), ctx).snippet).toBe(
      'Vera lifted 1,540 lb — about as much as 1 cow 🐄',
    );
    expect(postPreview(post({ body: '', authorId: 'me', card }), ctx).snippet).toBe('You lifted 1,540 lb — about as much as 1 cow 🐄');
    expect(postPreview(post({ body: '', authorId: 'vk', authorName: 'Vera', card: { kind: 'sticker', stickerKey: 'lion', shiny: false, count: 1 } }), ctx).snippet).toBe(
      'Vera earned the Lion sticker 🦁',
    );
  });

});

describe('zoo', () => {
  const [a, b] = STICKERS;
  it('picks the sticker first earned most recently and counts the whole book', () => {
    const z = zooSummary([
      { key: a.key, count: 3, shiny: false, firstEarnedAt: '2026-11-01T10:00:00Z' },
      { key: b.key, count: 1, shiny: true, firstEarnedAt: '2026-11-05T10:00:00Z' },
      { key: 'retired-sticker', count: 1, shiny: false, firstEarnedAt: '2026-11-06T10:00:00Z' },
    ], true, true);
    expect(z.newest).toEqual({ key: b.key, name: b.name, shiny: true, earnedAt: '2026-11-05T10:00:00Z' });
    expect(z.owned).toBe(2);
    expect(z.total).toBe(STICKERS.length);
    expect(z.label).toBe(`Zoo 2 of ${STICKERS.length}`);
    expect(z.fraction).toBeCloseTo(2 / STICKERS.length);
  });

  it('is empty before the first sticker', () => {
    expect(zooSummary([])).toMatchObject({ newest: null, owned: 0, label: 'Zoo 0 of 60', fraction: 0 });
    expect(zooSummary([], true)).toMatchObject({ label: 'Zoo 0 of 104' });
    expect(zooSummary([], true, true)).toMatchObject({ label: `Zoo 0 of ${STICKERS.length}` });
  });

  it('routes through one helper', () => {
    expect(zooHref()).toBe('/zoo');
  });
});

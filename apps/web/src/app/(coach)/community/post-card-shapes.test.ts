import { describe, expect, it } from 'vitest';
import { cardText, parseCard, type Units } from '@caltracker/shared';

// The coach web feed (data.ts parseCard -> post-card.tsx CardView -> cardText) reads the same stored card as the phone.
// These are the four workout cards a post can now hold, shaped as public.build_community_card writes them.
const UNITS: Units = 'kg';
const base = { kind: 'workout', logId: '11111111-1111-4111-8111-111111111111', workoutName: 'Push day', finishedAt: '2026-12-21T10:00:00Z', exerciseCount: 5, setCount: 15, volumeKg: 1200 };
const summary = { hasPrevious: true, metric: 'load', current: 1200, previous: 1100, up: 3, same: 1, total: 4 };
const sticker = { stickerKey: 'yeti', multiple: 12, shiny: false };
const off = { stickerKey: null, multiple: null, shiny: false };

describe('coach web feed: workout cards of every share choice', () => {
  it('sticker only (no summary): the animal and the sentence', () => {
    const card = parseCard({ ...base, ...sticker });
    expect(card).not.toBeNull();
    const t = cardText(card!, UNITS, 'Parv Jain');
    expect(t.stickerKey).toBe('yeti');
    expect(t.title.length).toBeGreaterThan(0);
  });
  it('both: sticker still drawn, summary field accepted', () => {
    const card = parseCard({ ...base, ...sticker, summary });
    expect(card).not.toBeNull();
    expect(cardText(card!, UNITS, 'Parv Jain').stickerKey).toBe('yeti');
  });
  it('summary only (sticker off): parses, no animal, still a readable headline and counts', () => {
    const card = parseCard({ ...base, ...off, summary, summaryExercises: [] });
    expect(card).not.toBeNull();
    const t = cardText(card!, UNITS, 'Parv Jain');
    expect(t.stickerKey).toBeNull();
    expect(t.title.length).toBeGreaterThan(0);
    expect(t.lines.join(' ')).toContain('5 exercises');
  });
  it('an old card without any summary fields is unchanged', () => {
    const card = parseCard({ kind: 'workout', logId: base.logId, workoutName: 'Legs', finishedAt: base.finishedAt, exerciseCount: 4, setCount: 12, ...sticker });
    expect(card).not.toBeNull();
    const t = cardText(card!, UNITS, 'Parv Jain');
    expect(t.stickerKey).toBe('yeti');
    expect(t.lines.join(' ')).toContain('4 exercises');
  });
  it('a malformed stored card becomes no card (the post shows its text only), never a crash', () => {
    expect(parseCard({ kind: 'workout', summary: 'nope' })).toBeNull();
    expect(parseCard(null)).toBeNull();
  });
});

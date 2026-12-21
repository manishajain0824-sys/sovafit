import { describe, expect, it } from 'vitest';
import { parseCard } from '../../src/community/schema';
import { shareAvailable, shareCanPost, shareRequestFor, summaryOnly } from '../../src/community/share-choice';

const base = { kind: 'workout' as const, logId: '11111111-1111-4111-8111-111111111111' };

describe('shareRequestFor', () => {
  const on = { sticker: true, summary: true, exercises: false };
  it('always names both ticks, so the summary is never shared unasked', () => {
    expect(shareRequestFor(base, on)).toEqual({ ...base, sticker: true, summary: true });
    expect(shareRequestFor(base, { ...on, sticker: false })).toEqual({ ...base, sticker: false, summary: true });
    expect(shareRequestFor(base, { ...on, summary: false })).toEqual({ ...base, sticker: true, summary: false });
  });
  it('asks for each exercise only while the summary is ticked and the switch is on', () => {
    expect(shareRequestFor(base, { ...on, exercises: true })).toEqual({ ...base, sticker: true, summary: true, exercises: true });
    expect(shareRequestFor(base, { sticker: true, summary: false, exercises: true })).toEqual({ ...base, sticker: true, summary: false });
  });
  it('leaves other cards alone', () => {
    const pr = { kind: 'pr' as const, logId: base.logId };
    expect(shareRequestFor(pr, { sticker: false, summary: false, exercises: true })).toEqual(pr);
  });
});

describe('shareCanPost', () => {
  it('needs at least one listed item ticked', () => {
    expect(shareCanPost({ sticker: true, summary: true }, { sticker: false, summary: false })).toBe(false);
    expect(shareCanPost({ sticker: true, summary: true }, { sticker: true, summary: false })).toBe(true);
    expect(shareCanPost({ sticker: false, summary: true }, { sticker: true, summary: false })).toBe(false);
    // nothing listed (no tick list): the plain card posts as before
    expect(shareCanPost({ sticker: false, summary: false }, { sticker: true, summary: true })).toBe(true);
    expect(shareCanPost({ sticker: false, summary: true }, { sticker: false, summary: true })).toBe(true);
  });
});

describe('shareAvailable', () => {
  it('lists what the full card carries', () => {
    const sm = { hasPrevious: false, metric: 'load', current: 1, previous: null, up: 0, same: 0, total: 1 };
    expect(shareAvailable({ kind: 'workout', stickerKey: 'yeti', summary: sm } as never)).toEqual({ sticker: true, summary: true });
    // a summary with nothing in it (no total, no measured exercise) would draw an empty box
    expect(shareAvailable({ kind: 'workout', summary: { ...sm, metric: null, total: 0 } } as never)).toEqual({ sticker: false, summary: false });
    expect(shareAvailable({ kind: 'workout', stickerKey: null } as never)).toEqual({ sticker: false, summary: false });
    expect(shareAvailable({ kind: 'workout', summary: sm } as never)).toEqual({ sticker: false, summary: true });
  });
});

describe('summaryOnly', () => {
  it('is a workout card with a summary and no sticker', () => {
    expect(summaryOnly({ kind: 'workout', summary: {} } as never)).toBe(true);
    expect(summaryOnly({ kind: 'workout', stickerKey: 'yeti', summary: {} } as never)).toBe(false);
    expect(summaryOnly({ kind: 'workout' } as never)).toBe(false);
    expect(summaryOnly({ kind: 'pr' } as never)).toBe(false);
  });
});

describe('a summary-only card, shaped as the database builds it (sticker off)', () => {
  const dbCard = {
    kind: 'workout', logId: base.logId, workoutName: 'Push day', finishedAt: '2026-12-21T10:00:00Z', exerciseCount: 5, setCount: 15,
    stickerKey: null, multiple: null, shiny: false, volumeKg: 100,
    summary: { hasPrevious: true, metric: 'load', current: 100, previous: 90, up: 1, same: 0, total: 1 },
  };
  it('still parses for every reader and draws as the summary alone', () => {
    const card = parseCard(dbCard);
    expect(card).not.toBeNull();
    expect(card && summaryOnly(card)).toBe(true);
  });
});

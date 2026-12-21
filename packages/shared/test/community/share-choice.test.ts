import { describe, expect, it } from 'vitest';
import { shareAvailable, shareCanPost, shareRequestFor, summaryOnly } from '../../src/community/share-choice';

const base = { kind: 'workout' as const, logId: '11111111-1111-4111-8111-111111111111' };

describe('shareRequestFor', () => {
  it('both ticked asks for the default card (sticker and summary)', () => {
    expect(shareRequestFor(base, { sticker: true, summary: true, exercises: false })).toEqual(base);
  });
  it('leaves out what is unticked', () => {
    expect(shareRequestFor(base, { sticker: false, summary: true, exercises: false })).toEqual({ ...base, sticker: false });
    expect(shareRequestFor(base, { sticker: true, summary: false, exercises: false })).toEqual({ ...base, summary: false });
  });
  it('asks for each exercise only while the summary is ticked and the switch is on', () => {
    expect(shareRequestFor(base, { sticker: true, summary: true, exercises: true })).toEqual({ ...base, exercises: true });
    expect(shareRequestFor(base, { sticker: true, summary: false, exercises: true })).toEqual({ ...base, summary: false });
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
    expect(shareCanPost({ sticker: false, summary: true }, { sticker: false, summary: true })).toBe(true);
  });
});

describe('shareAvailable', () => {
  it('lists what the full card carries', () => {
    expect(shareAvailable({ kind: 'workout', stickerKey: 'yeti', summary: {} } as never)).toEqual({ sticker: true, summary: true });
    expect(shareAvailable({ kind: 'workout', stickerKey: null } as never)).toEqual({ sticker: false, summary: false });
    expect(shareAvailable({ kind: 'workout', summary: {} } as never)).toEqual({ sticker: false, summary: true });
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

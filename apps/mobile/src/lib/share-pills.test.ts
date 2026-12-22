import { describe, expect, it } from 'vitest';
import { sharePills, shareSheetState } from './share-pills';

describe('sharePills', () => {
  it('both earned and ticked: both on, nothing disabled', () => {
    expect(sharePills({ sticker: true, summary: true }, { sticker: true, summary: true })).toEqual({
      sticker: { shown: true, on: true, disabled: false },
      summary: { shown: true, on: true, disabled: false },
    });
  });
  it('a workout with no sticker: Sticker shows greyed, unticked and disabled; Summary is the only live pill', () => {
    // The default ticks start with sticker on, but a sticker that was not earned never looks ticked.
    expect(sharePills({ sticker: false, summary: true }, { sticker: true, summary: true })).toEqual({
      sticker: { shown: true, on: false, disabled: true },
      summary: { shown: true, on: true, disabled: false },
    });
  });
  it('unticked pills show empty', () => {
    expect(sharePills({ sticker: true, summary: true }, { sticker: false, summary: false })).toEqual({
      sticker: { shown: true, on: false, disabled: false },
      summary: { shown: true, on: false, disabled: false },
    });
  });
  it('no summary available: Summary is not listed', () => {
    expect(sharePills({ sticker: true, summary: false }, { sticker: true, summary: true }).summary).toEqual({ shown: false, on: false, disabled: false });
  });
});

describe('shareSheetState', () => {
  const av = { sticker: true, summary: true };
  const run = (o: Partial<Parameters<typeof shareSheetState>[0]>) => shareSheetState({ workoutCard: true, available: av, ticks: { sticker: true, summary: true }, preparing: false, hasCard: true, hasPreview: false, ...o });
  it('something ticked: Post enabled, placeholder while the preview loads, no note', () => {
    expect(run({})).toEqual({ canPost: true, postDisabled: false, showNothingTicked: false, showCardPlaceholder: true });
  });
  it('nothing ticked: Post disabled, the note shows, and the "Your workout card" box is gone', () => {
    expect(run({ ticks: { sticker: false, summary: false } })).toEqual({ canPost: false, postDisabled: true, showNothingTicked: true, showCardPlaceholder: false });
  });
  it('preparing disables Post but keeps the rules', () => {
    expect(run({ preparing: true })).toMatchObject({ canPost: true, postDisabled: true });
  });
  it('a loaded preview replaces the placeholder', () => {
    expect(run({ hasPreview: true }).showCardPlaceholder).toBe(false);
  });
  it('before the first preview (availability unknown) or for a non-workout card, posting is allowed', () => {
    expect(run({ available: null, ticks: { sticker: false, summary: false } }).canPost).toBe(true);
    expect(run({ workoutCard: false, ticks: { sticker: false, summary: false } }).canPost).toBe(true);
  });
  it('a workout with no sticker: ticking only the (disabled, never-on) sticker is not enough', () => {
    expect(run({ available: { sticker: false, summary: true }, ticks: { sticker: true, summary: false } }).canPost).toBe(false);
  });
});

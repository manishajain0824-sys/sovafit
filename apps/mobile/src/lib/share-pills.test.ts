import { describe, expect, it } from 'vitest';
import { sharePills } from './share-pills';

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

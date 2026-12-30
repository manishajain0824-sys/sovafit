import { describe, expect, it } from 'vitest';
import { TAG_INFO } from './tag-info';

describe('the set tag explanation sheets', () => {
  it('a set to failure is titled "To failure", with no F (its row shows only the number)', () => {
    expect(TAG_INFO.failure.title).toBe('To failure');
    expect(TAG_INFO.failure.lines).toEqual(['Keep going until you can’t do another rep with good form.', 'Type the reps you got, then tick it.']);
  });
  it('warm-up and drop keep their W and ↓ titles', () => {
    expect(TAG_INFO.warmup.title).toBe('W · Warm-up set');
    expect(TAG_INFO.drop.title).toBe('↓ Drop set');
  });
});

import { describe, expect, it } from 'vitest';
import { MUSCLE_IDS } from '../../src/anatomy/muscles';
import { LIBRARY_MUSCLE_WORDS, muscleIdsOf } from '../../src/exercises/muscle-map';
import { MUSCLE_CHIP_MUSCLES } from '../../src/exercises/search';

describe('muscle vocabulary bridge', () => {
  it('knows exactly the muscle words the library uses', () => {
    expect([...LIBRARY_MUSCLE_WORDS].sort()).toEqual(Object.values(MUSCLE_CHIP_MUSCLES).flat().sort());
    expect(LIBRARY_MUSCLE_WORDS).toHaveLength(17);
  });

  it('maps every word to at least one muscle', () => {
    for (const word of LIBRARY_MUSCLE_WORDS) expect(muscleIdsOf([word]).length, word).toBeGreaterThan(0);
  });

  it('reaches every muscle id once nearby muscles are included', () => {
    expect(muscleIdsOf(LIBRARY_MUSCLE_WORDS, { related: true })).toEqual([...MUSCLE_IDS]);
  });

  it('keeps nearby muscles out unless asked, so volume is not counted for them', () => {
    expect(muscleIdsOf(['shoulders', 'abdominals', 'calves'])).toEqual(['shoulders', 'abs', 'obliques', 'calves']);
    expect(muscleIdsOf(['shoulders'], { related: true })).toEqual(['shoulders', 'rotator_cuff']);
  });

  it('gives each muscle once, in catalogue order, and ignores unknown words', () => {
    expect(muscleIdsOf(['glutes', 'abductors', 'Middle Back ', 'wings'])).toEqual(['mid_lower_traps', 'tfl', 'glute_medius', 'glute_max']);
    expect(muscleIdsOf([])).toEqual([]);
  });
});

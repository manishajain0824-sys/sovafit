import { describe, expect, it } from 'vitest';
import { chipScrollTarget } from './chip-scroll-logic';

const base = { chipX: 0, chipWidth: 80, viewportWidth: 300, contentWidth: 900, offset: 0 };

describe('chipScrollTarget', () => {
  it('does not scroll when the chip is already fully visible', () => {
    expect(chipScrollTarget({ ...base, chipX: 100 })).toBeNull();
    expect(chipScrollTarget({ ...base, chipX: 0 })).toBeNull();
    expect(chipScrollTarget({ ...base, chipX: 220 })).toBeNull(); // right edge exactly at the viewport edge
    expect(chipScrollTarget({ ...base, chipX: 400, offset: 350 })).toBeNull();
  });

  it('centres a chip that is off to the right', () => {
    // centre of chip = 640; minus half the viewport (150) = 490
    expect(chipScrollTarget({ ...base, chipX: 600 })).toBe(490);
  });

  it('centres a chip that is partly cut off on the right', () => {
    expect(chipScrollTarget({ ...base, chipX: 250 })).toBe(140);
  });

  it('centres a chip that is off to the left', () => {
    expect(chipScrollTarget({ ...base, chipX: 300, offset: 500 })).toBe(190);
  });

  it('clamps to the end of the row for the last chip', () => {
    expect(chipScrollTarget({ ...base, chipX: 820 })).toBe(600);
  });

  it('clamps to the start of the row for the first chip', () => {
    expect(chipScrollTarget({ ...base, chipX: 0, offset: 400 })).toBe(0);
  });

  it('does not scroll when the row fits the viewport', () => {
    expect(chipScrollTarget({ ...base, contentWidth: 280, chipX: 200, offset: 0 })).toBeNull();
  });

  it('does not scroll before anything has been measured', () => {
    expect(chipScrollTarget({ ...base, viewportWidth: 0, chipX: 600 })).toBeNull();
    expect(chipScrollTarget({ ...base, chipWidth: 0, chipX: 600 })).toBeNull();
  });

  it('returns null when the clamped target equals the current offset', () => {
    expect(chipScrollTarget({ ...base, chipX: 590, chipWidth: 400, offset: 600, viewportWidth: 300 })).toBeNull();
  });
});

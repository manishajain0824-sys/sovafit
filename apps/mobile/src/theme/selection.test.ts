import { describe, expect, it, vi } from 'vitest';

vi.mock('./android-start', () => ({ START: { scheme: 'light' } }));

const { selectionProps: other } = await import('./selection');
const { selectionPropsFor } = await import('./selection.android');

describe('text selection colours', () => {
  it('iPhone gets no props at all', () => {
    expect(other).toEqual({});
  });
  it('Android draws the caret and handles solid and the highlight see-through, in each theme', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const p = selectionPropsFor(scheme);
      expect(p.cursorColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.selectionHandleColor).toBe(p.cursorColor);
      expect(p.selectionColor).toMatch(/^rgba\(.*0\.\d+\)$/);
    }
  });
});

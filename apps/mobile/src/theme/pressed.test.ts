import { describe, expect, it, vi } from 'vitest';

vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.75 }));
const { withPressed } = await import('./pressed');

describe('withPressed (audit D5: every tappable shows it was pressed)', () => {
  it('keeps the base style and adds the shared pressed fade while pressed', () => {
    const base = { padding: 8 };
    expect(withPressed(base)({ pressed: false })).toEqual([base, false]);
    expect(withPressed(base)({ pressed: true })).toEqual([base, { opacity: 0.75 }]);
  });
  it('takes a style list too', () => {
    const list = [{ padding: 8 }, { borderRadius: 4 }];
    expect(withPressed(list)({ pressed: true })).toEqual([list, { opacity: 0.75 }]);
  });
});

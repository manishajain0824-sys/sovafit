import { describe, expect, it, vi } from 'vitest';

// The component is called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/theme/theme', () => ({ elevatedFill: 'elevated', palette: new Proxy({}, { get: (_t, k) => String(k) }), pressedOpacity: 0.7, space: { 1: 4, 2: 8, 4: 16 }, TITLE_MAX_SCALE: 1.3 }));
vi.mock('./icons', () => ({ ChevronIcon: 'ChevronIcon', CloseIcon: 'CloseIcon' }));
const look = { restyled: false, darkRefresh: false };
vi.mock('@/theme/use-theme', () => ({
  useTheme: () => ({
    ...look,
    colors: { line: 'LINE', text: 'text' },
    // As the real lift: a 1 px divider-coloured edge in both refreshed looks, nothing otherwise.
    lift: () => (look.restyled ? { borderWidth: 1, borderColor: 'DIVIDER' } : null),
    sheetTitle: () => null,
    text: () => ({}),
  }),
}));

const { CloseButton } = await import('./nav-buttons');

type El = { type: (p: unknown) => El; props: Record<string, unknown> };
function flat(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) return (style || {}) as Record<string, unknown>;
  const parts: unknown[] = style;
  return Object.assign({}, ...parts.map((s) => flat(s))) as Record<string, unknown>;
}
/** The round button's style as drawn (not pressed). */
function round(restyled: boolean, darkRefresh: boolean): Record<string, unknown> {
  Object.assign(look, { restyled, darkRefresh });
  const outer = CloseButton({ onPress: () => undefined }) as unknown as El;
  const pressable = outer.type(outer.props);
  return flat((pressable.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));
}

describe('the round close and back buttons', () => {
  it('have a visible 1 px edge in the refreshed Dark (the field edge; the divider colour did not show on the sheet)', () => {
    expect(round(true, true)).toMatchObject({ borderWidth: 1, borderColor: 'LINE' });
  });
  it('are as before in the refreshed Light and in the older looks', () => {
    expect(round(true, false)).toMatchObject({ borderWidth: 1, borderColor: 'DIVIDER' });
    expect(round(false, false).borderColor).toBeUndefined();
    expect(round(false, false).borderWidth).toBeUndefined();
  });
});

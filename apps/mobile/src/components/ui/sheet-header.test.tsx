import { describe, expect, it, vi } from 'vitest';

// The component is called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, View: 'View' }));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/theme/theme', () => ({ space: { 1: 4 } }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ space: { 1: 4, 2: 8, 3: 12, 4: 16 } }) }));

const { SheetHeader, isScrolledUnder, sheetFormTop } = await import('./sheet-header');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

function flatStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) return (style ?? {}) as Record<string, unknown>;
  const parts: unknown[] = style;
  return Object.assign({}, ...parts.map((s) => flatStyle(s))) as Record<string, unknown>;
}
const header = (scrolled: boolean) => SheetHeader({ scrolled, children: 'Title' }) as unknown as El;

const children = (el: El): unknown[] => (Array.isArray(el.props.children) ? el.props.children : [el.props.children]);
const hasDivider = (el: El) => children(el).some((c) => (c as El | null)?.type === 'Divider');

describe('the sheet header (Log a metric and the other form sheets)', () => {
  it('keeps room under the title, so the form never touches it', () => {
    const el = header(false);
    expect(flatStyle(el.props.style).paddingBottom).toBe(12);
    // With the form's own top padding, 16 pt under the title at rest, as before the header kept room.
    expect(12 + sheetFormTop).toBe(16);
  });

  it('marks the edge with a hairline only once the form is scrolled up under it (number pad up)', () => {
    expect(hasDivider(header(false))).toBe(false);
    expect(hasDivider(header(true))).toBe(true);
  });

  it('counts the form as scrolled under past a point, not at rest or on an overscroll bounce', () => {
    expect(isScrolledUnder(0)).toBe(false);
    expect(isScrolledUnder(-20)).toBe(false);
    expect(isScrolledUnder(0.5)).toBe(false);
    expect(isScrolledUnder(40)).toBe(true);
  });
});

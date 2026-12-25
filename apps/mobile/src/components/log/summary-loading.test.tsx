import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, View: 'View' }));
vi.mock('@caltracker/design-tokens', () => ({ groupSpace: { betweenCards: 14, insideRows: 8 } }));
vi.mock('@/components/ui', () => ({ Card: 'Card', Skeleton: 'Skeleton' }));

const { SummaryLoading } = await import('./summary-loading');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

describe('SummaryLoading', () => {
  const tree = () => walk(SummaryLoading({ back: { type: 'BackButton', props: { testID: 'summary-back' } } as never }));

  it('shows the Back button at once', () => {
    expect(tree().some((e) => e.props.testID === 'summary-back')).toBe(true);
  });

  it('draws the screen in grey shapes: a title, two cards, three stat blocks', () => {
    const els = tree();
    expect(els.filter((e) => e.type === 'Card')).toHaveLength(2);
    expect(els.filter((e) => e.type === 'Skeleton').length).toBeGreaterThanOrEqual(10);
  });

  it('is one "Loading" group for VoiceOver', () => {
    const root = tree()[0];
    expect(root?.props.testID).toBe('summary-loading');
    expect(root?.props.accessibilityLabel).toBe('Loading');
  });
});

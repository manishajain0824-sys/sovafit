import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// No renderer in this app. A tiny one that keeps state the way React does: per place in the tree, and a new `key` starts
// that place again. So a tick held inside the page that is drawn again would be lost here too.
const tree = vi.hoisted(() => {
  const kept = new Map<string, unknown[]>();
  const now = { path: '', at: 0 };
  return {
    kept,
    now,
    useState: (initial: unknown) => {
      const cells = kept.get(now.path) ?? [];
      kept.set(now.path, cells);
      const i = now.at++;
      if (!(i in cells)) cells[i] = initial;
      return [cells[i], (v: unknown) => void (cells[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(cells[i]) : v)];
    },
  };
});
vi.mock('react', async (original) => ({ ...(await original<object>()), useState: tree.useState, useEffect: () => undefined }));
vi.mock('react-native', () => ({
  Keyboard: { dismiss: vi.fn() },
  BackHandler: { exitApp: vi.fn() },
  Platform: { OS: 'ios' },
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
}));
vi.mock('react-native-screens', () => ({ FullWindowOverlay: 'FullWindowOverlay' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: 'SafeAreaProvider', initialWindowMetrics: null }));
vi.mock('@/components/ui/app-modal', () => ({ PageAboveSheets: 'PageAboveSheets' }));
vi.mock('@/components/auth-shell', () => ({ AuthShell: 'AuthShell' }));
vi.mock('@/components/ui', () => ({ Button: 'Button' }));
vi.mock('@/lib/join-consent', () => ({ pressContinue: vi.fn(), tickNow: vi.fn() }));
vi.mock('@/lib/join-consent-api', () => ({ agreementQueue: { add: vi.fn(), flush: vi.fn() } }));
vi.mock('@/lib/sign-out-prompt', () => ({ askToSignOut: vi.fn() }));
vi.mock('@/theme/theme', () => ({ palette: { bg: 'bg' } }));
vi.mock('@/theme/use-appearance', () => ({ useAppearanceKey: () => 'light' }));
vi.mock('./consent-parts', () => ({ AgreementAsk: 'AgreementAsk', ConsentBanner: 'ConsentBanner', PageLink: 'PageLink', QuietButton: 'QuietButton' }));

const { AgreementQuestion } = await import('./agreement-question');

type Props = Record<string, unknown> & { children?: ReactNode };
/** Draws everything and returns what is on screen; state of places no longer there is dropped. */
function draw(root: ReactElement): ReactElement<Props>[] {
  const seen = new Set<string>();
  const out: ReactElement<Props>[] = [];
  const walk = (node: ReactNode, path: string) => {
    if (Array.isArray(node)) return node.forEach((n: ReactNode, i) => walk(n, `${path}/${i}`));
    if (!isValidElement<Props>(node)) return;
    const { type, key } = node;
    const here = `${path}/${typeof type === 'function' ? type.name : String(type)}#${key ?? ''}`;
    if (typeof type === 'function') {
      seen.add(here);
      tree.now.path = here;
      tree.now.at = 0;
      walk((type as (p: Props) => ReactNode)(node.props), here);
    } else {
      out.push(node);
      walk(node.props.children, here);
    }
  };
  walk(root, '');
  [...tree.kept.keys()].filter((k) => !seen.has(k)).forEach((k) => tree.kept.delete(k));
  return out;
}
const onTouching = vi.fn();
const at = (raise: number) =>
  draw(createElement(AgreementQuestion, { raise, onTouching, userId: 'u1', kept: false, onKept: vi.fn(), onDone: vi.fn(), onDelete: vi.fn() }));
const box = (screen: ReactElement<Props>[]) => screen.find((e) => e.type === 'AgreementAsk')!.props as unknown as { on: boolean; onToggle: () => void };

beforeEach(() => tree.kept.clear());

describe('AgreementQuestion', () => {
  it('keeps a tick when the page is put back on top', () => {
    expect(box(at(0)).on).toBe(false);
    box(at(0)).onToggle();
    expect(box(at(0)).on).toBe(true);
    const again = at(1);
    expect(again.find((e) => e.type === 'FullWindowOverlay')?.key).toBe('1'); // drawn again: that is what puts it on top
    expect(box(again).on).toBe(true);
  });

  it('tells when a finger is on the page, until the last one is lifted', () => {
    const page = at(0).find((e) => e.props.testID === 'agreement-question')!.props as Record<'onTouchStart' | 'onTouchEnd' | 'onTouchCancel', (e: unknown) => void>;
    const left = (n: number) => ({ nativeEvent: { touches: Array(n).fill({}) } });
    page.onTouchStart(left(1));
    page.onTouchEnd(left(1));
    page.onTouchEnd(left(0));
    page.onTouchStart(left(1));
    page.onTouchCancel(left(0));
    expect(onTouching.mock.calls.flat()).toEqual([true, true, false, true, false]);
  });

  it('starts empty after it was taken away (Delete account)', () => {
    box(at(0)).onToggle();
    draw(createElement('View'));
    expect(box(at(0)).on).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
const env = vi.hoisted(() => ({ large: false }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => env.large }));
vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.6 }));
vi.mock('@/components/ui/painter-account', async () => await import('../ui/painter-account'));
vi.mock('@/lib/delete-confirm', async () => await import('../../lib/delete-confirm'));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { DeleteConfirmDialog } = await import('./delete-confirm-dialog');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
function all(node: unknown): El[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== 'object') return [];
  const el = node as El;
  return [el, ...all(el.props.children)];
}
const byId = (root: unknown, id: string) => all(root).find((e) => e.props.testID === id);
const textOf = (el: El | undefined): string => all(el?.props.children).length ? all(el?.props.children).map((c) => (typeof c.props.children === 'string' ? c.props.children : '')).join('') : '';

describe('the "Are you sure?" dialog', () => {
  const render = (visible: boolean) => {
    const onNo = vi.fn();
    const onYes = vi.fn();
    const onShow = vi.fn();
    const root = DeleteConfirmDialog({ visible, scheme: 'dark', onShow, onNo, onYes }) as unknown as El;
    return { root, onShow, onNo, onYes };
  };

  it('shows only when asked', () => {
    expect(render(false).root.props.visible).toBe(false);
    expect(render(true).root.props.visible).toBe(true);
  });

  it('tells the screen when it is on show, for the half second Yes waits', () => {
    const { root, onShow } = render(true);
    (root.props.onShow as () => void)();
    expect(onShow).toHaveBeenCalledTimes(1);
  });

  it('No calls onNo only; Android Back and the screen-reader escape are No too', () => {
    const { root, onNo, onYes } = render(true);
    (byId(root, 'delete-confirm-no')!.props.onPress as () => void)();
    (root.props.onRequestClose as () => void)();
    (byId(root, 'delete-confirm-dialog')!.props.onAccessibilityEscape as () => void)();
    expect(onNo).toHaveBeenCalledTimes(3);
    expect(onYes).not.toHaveBeenCalled();
  });

  it('Yes calls onYes once and never onNo', () => {
    const { root, onNo, onYes } = render(true);
    (byId(root, 'delete-confirm-yes')!.props.onPress as () => void)();
    expect(onYes).toHaveBeenCalledTimes(1);
    expect(onNo).not.toHaveBeenCalled();
  });

  it('No comes before Yes (read first), with the Luis wording and button roles', () => {
    const { root } = render(true);
    const ids = all(root).map((e) => e.props.testID).filter(Boolean);
    expect(ids.indexOf('delete-confirm-no')).toBeLessThan(ids.indexOf('delete-confirm-yes'));
    expect(textOf(byId(root, 'delete-confirm-no'))).toBe('No');
    expect(textOf(byId(root, 'delete-confirm-yes'))).toBe('Yes, delete my account');
    expect(byId(root, 'delete-confirm-title')!.props.children).toBe('Are you sure?');
    expect(byId(root, 'delete-confirm-yes')!.props.accessibilityRole).toBe('button');
    expect(byId(root, 'delete-confirm-dialog')!.props.accessibilityViewIsModal).toBe(true);
  });

  it('stacks No over Yes at large text only, the same two answers in the same order', () => {
    const look = () => {
      const { root } = render(true);
      const yes = byId(root, 'delete-confirm-yes')!;
      const row = all(root).find((e) => Array.isArray(e.props.children) && e.props.children.includes(yes))!;
      const ids = all(row).map((e) => e.props.testID).filter(Boolean);
      return { row: row.props.style, yes: (yes.props.style as (s: { pressed: boolean }) => unknown[])({ pressed: false })[0], ids };
    };
    expect(look()).toMatchObject({ row: { flexDirection: 'row' }, yes: { flex: 1, borderLeftWidth: 1 } });
    env.large = true;
    const large = look();
    env.large = false;
    expect(large).toMatchObject({ row: { flexDirection: 'column' }, yes: { borderTopWidth: 1 }, ids: ['delete-confirm-no', 'delete-confirm-yes'] });
    expect(large.yes).not.toHaveProperty('flex');
  });

  it('tapping the scrim does nothing (no accidental answer)', () => {
    const { root } = render(true);
    expect(byId(root, 'delete-confirm-scrim')!.props.onPress).toBeUndefined();
  });
});

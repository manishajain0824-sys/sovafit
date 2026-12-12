import { beforeEach, describe, expect, it, vi } from 'vitest';

// The component is called as a function (no renderer): React Native's primitives are plain tags here.
const openSettings = vi.fn();
const requestPermission = vi.fn();
let permission: string | null = null;
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, View: 'View', Text: 'Text', Linking: { openSettings } }));
vi.mock('@/components/ui', () => ({ Button: 'Button' }));
vi.mock('@/lib/platform-copy', () => ({ SETTINGS_APP: 'Settings' }));
vi.mock('@/lib/use-push', () => ({ usePush: () => ({ permission, requestPermission }) }));
vi.mock('@caltracker/design-tokens', () => ({ borderWidth: { card: 1 } }));
vi.mock('@/theme/theme', () => ({ palette: { celebrateBg: 'bg', line: 'line' }, tintCaption: 'tint' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), space: { 2: 8, 4: 16 }, radius: { button: 12 } }) }));

const { NotificationsOffBanner } = await import('./notifications-off-banner');

type El = { type: unknown; props: { onPress: () => void; title: string; testID: string; children?: unknown } };
const kids = (el: El): El[] => [el.props.children].flat(5).filter(Boolean) as El[];
const find = (el: El, pred: (e: El) => boolean): El | undefined => {
  if (pred(el)) return el;
  for (const k of kids(el)) if (typeof k === 'object') { const f = find(k, pred); if (f) return f; }
  return undefined;
};
const render = (props = {}) => NotificationsOffBanner(props) as unknown as El | null;
const button = (el: El) => find(el, (e) => e.type === 'Button')!;

describe('the notifications-off banner', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is hidden until iOS has answered, and once allowed', () => {
    permission = null;
    expect(render()).toBeNull();
    permission = 'granted';
    expect(render()).toBeNull();
  });

  it('asks iOS when never asked', () => {
    permission = 'undetermined';
    const el = render()!;
    expect(el.props.testID).toBe('notifications-off-banner');
    expect(button(el).props.title).toBe('Turn on notifications');
    button(el).props.onPress();
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(openSettings).not.toHaveBeenCalled();
  });

  it('opens iPhone Settings when denied', () => {
    permission = 'denied';
    const el = render()!;
    expect(button(el).props.title).toBe('Open Settings');
    button(el).props.onPress();
    expect(openSettings).toHaveBeenCalledOnce();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('takes its own heading, caption and test id (the inbox)', () => {
    permission = 'denied';
    const el = render({ testID: 'inbox-notifications-off-banner', heading: 'Notifications are off', caption: 'Turn them on.' })!;
    expect(el.props.testID).toBe('inbox-notifications-off-banner');
    const texts = kids(el).filter((k) => k.type === 'Text').map((k) => k.props.children as string);
    expect(texts).toEqual(['Notifications are off', 'Turn them on.']);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real ErrorText, rendered with the fake hook runtime: VoiceOver hears each new error (PR 714 review: the old
// toast announced it, so moving the meal-plan errors inline must not go quiet).
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('../../lib/fake-hooks')).hooks }));
const announce = vi.fn();
const reported = vi.fn();
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: (m: string) => void announce(m) },
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path' }));
vi.mock('@caltracker/design-tokens', () => ({ buttonMinHeight: {}, tapTarget: { min: 44 } }));
vi.mock('@/theme/theme', () => ({ inputFill: 'x', palette: {}, pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), space: { 1: 4 } }) }));
vi.mock('./screen', () => ({ useRevealOnFocus: () => () => undefined }));
vi.mock('@/lib/error-shown', () => ({ errorTextContent: (_c: string, t?: string) => t ?? 'Catalogue text', reportErrorShown: (c: string) => void reported(c) }));

const { mount, unmount } = await import('../../lib/fake-hooks');
const { ErrorText } = await import('./text-field');

let copy = 'No signal. Try again when you are back online.';
beforeEach(() => {
  announce.mockClear();
  reported.mockClear();
});
afterEach(() => unmount());

describe('ErrorText', () => {
  it('announces the message once and counts it', () => {
    const view = mount(() => ErrorText({ code: 'meal_plan_save_failed', children: copy, testID: 'plan-error' }));
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(copy);
    expect(reported).toHaveBeenCalledWith('meal_plan_save_failed');
    view.rerender();
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('announces again when the message changes', () => {
    const view = mount(() => ErrorText({ code: 'meal_plan_save_failed', children: copy }));
    copy = 'Too many changes. Try again in a minute.';
    view.rerender();
    expect(announce).toHaveBeenLastCalledWith('Too many changes. Try again in a minute.');
    expect(announce).toHaveBeenCalledTimes(2);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@/theme/theme', () => ({ palette: { onPrimary: 'w', primary: 'p' }, pressedOpacity: 0.75 }));
vi.mock('./food-type', () => ({ font: () => ({}) }));

const { MessageCoachButton } = await import('./message-coach');

type El = { type: unknown; props: Record<string, unknown> };

describe('Message coach pill while a bottom bar shows', () => {
  it('is shown and reachable normally', () => {
    const wrap = MessageCoachButton({ onPress: () => undefined }) as unknown as El;
    expect(wrap.props.pointerEvents).toBeUndefined();
    expect(wrap.props.accessibilityElementsHidden).toBeFalsy();
  });

  it('keeps its space but is invisible, untouchable and hidden from VoiceOver when hidden', () => {
    const wrap = MessageCoachButton({ onPress: () => undefined, hidden: true }) as unknown as El;
    expect(wrap.props.style).toContainEqual({ opacity: 0 });
    expect(wrap.props.pointerEvents).toBe('none');
    expect(wrap.props.accessibilityElementsHidden).toBe(true);
    expect(wrap.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('the Food tab hides it while the added or failed bar is showing', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'app/(app)/(tabs)/(food)/food.tsx'), 'utf8');
    expect(src).toContain('<MessageCoachButton hidden={added !== null || failed !== null}');
  });
});

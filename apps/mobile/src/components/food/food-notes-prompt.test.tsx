// The Food tab's one-line Food notes card (MJ, 20 Dec, Q1): under Today's plan, until notes are sent.
import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ palette: {}, inputFill: 'fill', pressedOpacity: 0.75, radius: { pill: 999 } }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}) }));
vi.mock('@/components/food/plan-parts', () => ({ CheckIcon: 'CheckIcon' }));
vi.mock('@/components/food/tab-icons', () => ({ ThinChevron: 'ThinChevron' }));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
// The real copy (the alias isn't resolved in unit tests).
vi.mock('@/lib/food-notes-screen', () => import('../../lib/food-notes-screen'));

const { FoodNotesPrompt } = await import('./food-note-parts');

type El = { type: unknown; props: { testID?: string; accessibilityRole?: string; accessibilityLabel?: string; accessibilityHint?: string; onPress?: () => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

describe('FoodNotesPrompt', () => {
  it('is one button that names the coach and opens Food notes', () => {
    const onPress = vi.fn();
    const all = walk(FoodNotesPrompt({ coachName: 'Maya', onPress }));
    const card = all.find((e) => e.props.testID === 'food-notes-prompt');
    expect(card?.props.accessibilityRole).toBe('button');
    expect(card?.props.accessibilityLabel).toBe('Tell Coach Maya what you eat · 30 seconds');
    expect(card?.props.accessibilityHint).toBe('Opens Food notes');
    card?.props.onPress?.();
    expect(onPress).toHaveBeenCalledOnce();
    expect(all.some((e) => e.props.children === 'Tell Coach Maya what you eat · 30 seconds')).toBe(true);
  });

  it('says "your coach" with no coach name, and never a gendered pronoun', () => {
    const card = walk(FoodNotesPrompt({ coachName: null, onPress: () => undefined })).find((e) => e.props.testID === 'food-notes-prompt');
    expect(card?.props.accessibilityLabel).toBe('Tell your coach what you eat · 30 seconds');
    expect(card?.props.accessibilityLabel).not.toMatch(/\b(she|he|her|his|him)\b/i);
  });
});

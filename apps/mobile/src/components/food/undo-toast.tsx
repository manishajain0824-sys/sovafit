import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View, findNodeHandle } from 'react-native';
import { undoBarStyle } from '@/components/ui/painter-food';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '@/lib/use-large-text';
import { useSwipeDismiss } from '@/components/ui/use-swipe-dismiss';
import { font } from './food-type';
import { CheckIcon } from './plan-parts';

/** How long "Logged … · Undo" stays up. */
export const UNDO_MS = 5000;

/**
 * The ink bar after a one-tap log: "Logged Chicken rice bowl · 620 kcal" and a white Undo button. It is read out and
 * stays for UNDO_MS from each log (`id` changes per log, restarting the wait), then calls onHide. With VoiceOver on it
 * stays until Undo, the next log or leaving the screen, so there is time to reach the button.
 */
export function UndoToast({
  id,
  message,
  onUndo,
  onHide,
  testID = 'food-undo-toast',
  undoTestID = 'food-undo',
  durationMs = UNDO_MS,
  focusUndo = false,
  paused = false,
  action = 'Undo',
  stays = false,
  busyText = null,
  link = false,
}: {
  id: number;
  message: string | null;
  onUndo: () => void;
  onHide: () => void;
  /** The logger's Mark all uses the same bar with its own ids. */
  testID?: string;
  undoTestID?: string;
  /** How long it stays (the logger's set delete: 8 s). It waits while a finger is on it, then starts again. */
  durationMs?: number;
  /**
   * With VoiceOver on, each new message puts the focus on Undo (the logger's set delete: the row it was on is gone, so
   * the next thing to reach is the way back).
   */
  focusUndo?: boolean;
  /** The bar is out of sight (the logger's keypad is over it): the wait stops, and starts again once it shows. */
  paused?: boolean;
  /** The button's word. */
  action?: string;
  /** No time limit and no swiping away: only the button or the screen takes it down (Food's "Couldn't add …"). */
  stays?: boolean;
  /** While the button's work runs: its word then ("Adding…"); dimmed, and taps do nothing. */
  busyText?: string | null;
  /** The recipe page's look (drawing-v10): a tick before the words, and the action as an underlined link. */
  link?: boolean;
}) {
  const { scheme } = useTheme();
  const large = useLargeText();
  const inv = undoBarStyle(scheme);
  const undoRef = useRef<ComponentRef<typeof Pressable>>(null);
  const [held, setHeld] = useState(false);
  // Swipe sideways or down = hide now, the same as the wait running out.
  const swipe = useSwipeDismiss(() => hide.current());
  const hide = useRef(onHide);
  hide.current = onHide;
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => alive && setScreenReader(on));
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (!message) return;
    // Moving the focus would cut a separate announcement short: then Undo itself says what happened (its label).
    if (!focusUndo || !screenReader) {
      AccessibilityInfo.announceForAccessibility(`${message}. ${action} available.`);
      return;
    }
    // After the announcement has started and the bar is laid out.
    const t = setTimeout(() => {
      const tag = undoRef.current ? findNodeHandle(undoRef.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, 300);
    return () => clearTimeout(t);
  }, [message, id, focusUndo, screenReader, action]);
  useEffect(() => {
    // The link toast goes even with VoiceOver on: it covers a link, and its action is also on the page.
    if (!message || (screenReader && !link) || held || paused || stays) return;
    const t = setTimeout(() => hide.current(), durationMs);
    return () => clearTimeout(t);
  }, [message, id, screenReader, link, held, paused, durationMs, stays]);
  // The live region stays mounted (empty between messages), so screen readers keep watching it.
  if (!message) return <View accessibilityLiveRegion="polite" />;
  return (
    <View accessibilityLiveRegion="polite">
    <Animated.View
      style={[styles.bar, link && styles.linkBar, link && large && styles.stackBar, inv.bar, swipe.style]}
      {...(stays ? {} : swipe.handlers)}
      testID={testID}
      onTouchStart={() => setHeld(true)}
      onTouchEnd={() => setHeld(false)}
      onTouchCancel={() => setHeld(false)}
    >
      {link ? <CheckIcon size={16} color={inv.text.color} /> : null}
      <Text style={[link ? font(700, 13.5) : font(500, 15), link ? styles.linkWords : styles.text, link && large && styles.stackWords, inv.text]} numberOfLines={stays || link ? undefined : 2}>
        {message}
      </Text>
      <Pressable
        ref={undoRef}
        onPress={onUndo}
        disabled={busyText !== null}
        accessibilityState={{ disabled: busyText !== null, busy: busyText !== null }}
        accessibilityRole="button"
        accessibilityLabel={busyText ?? (focusUndo ? `${action}: ${message}` : action)}
        testID={undoTestID}
        style={({ pressed }) => [styles.undo, link ? styles.linkAction : inv.button, (pressed || busyText !== null) && { opacity: pressedOpacity }]}
      >
        <Text style={link ? [font(800, 13.5), styles.underline, inv.text] : [font(800, 15), inv.buttonText]}>{busyText ?? action}</Text>
      </Pressable>
    </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 8, paddingVertical: 4 },
  text: { flex: 1 },
  undo: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // The link bar: at large text the link goes under the words instead of squeezing them.
  linkBar: { minHeight: 50, flexWrap: 'wrap', paddingLeft: 14, paddingRight: 14, paddingVertical: 3 },
  linkWords: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  linkAction: { minWidth: 44, paddingHorizontal: 0, marginLeft: 'auto' },
  underline: { textDecorationLine: 'underline' },
  // Large text: words and link one under the other, so neither is squeezed into a narrow column.
  // No wrapping here: a column that wraps is as wide as its longest line, so the words would never break.
  stackBar: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', paddingVertical: 10 },
  stackWords: { flexGrow: 0, flexBasis: 'auto' },
});

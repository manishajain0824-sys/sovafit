import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View, findNodeHandle } from 'react-native';
import { undoBarStyle } from '@/components/ui/painter-food';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useSwipeDismiss } from '@/components/ui/use-swipe-dismiss';
import { font } from './food-type';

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
}) {
  const { scheme } = useTheme();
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
    if (!message || screenReader || held || paused || stays) return;
    const t = setTimeout(() => hide.current(), durationMs);
    return () => clearTimeout(t);
  }, [message, id, screenReader, held, paused, durationMs, stays]);
  // The live region stays mounted (empty between messages), so screen readers keep watching it.
  if (!message) return <View accessibilityLiveRegion="polite" />;
  return (
    <View accessibilityLiveRegion="polite">
    <Animated.View
      style={[styles.bar, inv.bar, swipe.style]}
      {...(stays ? {} : swipe.handlers)}
      testID={testID}
      onTouchStart={() => setHeld(true)}
      onTouchEnd={() => setHeld(false)}
      onTouchCancel={() => setHeld(false)}
    >
      <Text style={[font(500, 15), styles.text, inv.text]} numberOfLines={stays ? undefined : 2}>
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
        style={({ pressed }) => [styles.undo, inv.button, (pressed || busyText !== null) && { opacity: pressedOpacity }]}
      >
        <Text style={[font(800, 15), inv.buttonText]}>{busyText ?? action}</Text>
      </Pressable>
    </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 8, paddingVertical: 4 },
  text: { flex: 1 },
  undo: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { palette, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useReduceMotion } from './button';
import { toastFade } from './toast-logic';
import { useLargeText } from '@/lib/use-large-text';

/** How long a toast stays up before it fades away. */
export const TOAST_MS = 2600;

/**
 * A short confirmation ("Saved to Photos"; "Saved to Gallery" on Android) shown as a dark pill. It fades in, is read out
 * by screen readers, calls onHide after TOAST_MS so the owner can clear it, and fades out (150 ms) once cleared
 * (instant both ways with Reduce Motion). Give it to Screen's `toast` (or wrap it in ToastLayer) so it floats above the
 * tab bar instead of pushing the content (audit D1). Confirmations only: errors are inline (ErrorText, UI rules §11.3).
 */
export function Toast({ message, onHide, testID }: { message: string | null; onHide: () => void; testID?: string }) {
  const { text, space, radius } = useTheme();
  const large = useLargeText();
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const hide = useRef(onHide);
  hide.current = onHide;
  // The text stays drawn while it fades out after the owner clears `message` (gone at once with Reduce Motion).
  const [shown, setShown] = useState<string | null>(message);
  if (message && message !== shown) setShown(message);
  if (!message && shown && toastFade(reduceMotion).outMs === 0) setShown(null);

  useEffect(() => {
    const fade = toastFade(reduceMotion);
    if (!message) {
      if (fade.outMs === 0) return;
      const out = Animated.timing(opacity, { toValue: 0, duration: fade.outMs, useNativeDriver: true });
      out.start(({ finished }) => {
        if (finished) setShown(null);
      });
      return () => out.stop();
    }
    AccessibilityInfo.announceForAccessibility(message);
    opacity.setValue(fade.inMs === 0 ? 1 : 0);
    if (fade.inMs > 0) Animated.timing(opacity, { toValue: 1, duration: fade.inMs, useNativeDriver: true }).start();
    const t = setTimeout(() => hide.current(), TOAST_MS);
    return () => clearTimeout(t);
  }, [message, opacity, reduceMotion]);

  if (!shown) return null;
  // Words that wrap would be cut by the oval's ends: a card with normal corners at large text.
  return (
    <Animated.View
      testID={message ? testID : undefined}
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.pill, { opacity, borderRadius: large ? radius.card : radius.pill, paddingVertical: space[2], paddingHorizontal: space[4] }]}
    >
      <Text style={[text('button'), styles.label]}>✓ {shown}</Text>
    </Animated.View>
  );
}

/**
 * A layer over the bottom of a screen that floats a Toast `bottom` pt up, centred, without taking any taps or space.
 * Screen draws one for its `toast`; use it directly on screens without Screen (the sticker reveal).
 */
export function ToastLayer({ bottom, children }: { bottom: number; children: ReactNode }) {
  return (
    <View pointerEvents="box-none" style={[styles.layer, { bottom }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'center', backgroundColor: palette.ink },
  label: { color: white },
  layer: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
});

import { useMemo, useRef, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRowSwipe, type RowSwipeHost } from '@/components/log/set-table';
import { TrashIcon } from '@/components/ui/icons';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';

/** The width of the red panel, the same as the logger's "Delete set". */
const PANEL = 112;

/** Around lists of SwipeRemoveRow: one row open at a time. Gives `closeOpen` for the page to call when it scrolls. */
export function useSwipeRemoveHost(): { host: RowSwipeHost; closeOpen: () => void } {
  const open = useRef<{ current: () => void } | null>(null);
  return useMemo(() => {
    const closeOpen = () => {
      const row = open.current;
      open.current = null;
      row?.current();
    };
    return {
      closeOpen,
      host: {
        lockPager: () => undefined,
        pageBack: () => undefined,
        opened: (close) => {
          if (open.current !== close) closeOpen();
          open.current = close;
        },
        touched: (openHere) => {
          if (!openHere) closeOpen();
        },
      },
    };
  }, []);
}

/** VoiceOver has no swipe here: the row's main button offers the same Remove as an action. */
export const removeAction = (onRemove: () => void) => ({
  accessibilityActions: [{ name: 'remove', label: 'Remove' }],
  onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
    if (e.nativeEvent.actionName === 'remove') onRemove();
  },
});

/**
 * A Food list row that swipes left to a red "Remove" (approved drawing, 24 Dec), with the same swipe as the logger's set
 * rows. Tapping Remove takes the row off this list at once; the screen shows Undo.
 */
export function SwipeRemoveRow({ name, onRemove, testID, children }: { name: string; onRemove: () => void; testID: string; children: ReactNode }) {
  const swipe = useRowSwipe(true, true, onRemove);
  return (
    <View style={styles.box} {...swipe.handlers}>
      {swipe.revealed ? (
        <View style={styles.behind}>
          <Pressable
            onPress={swipe.confirm}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name} from this list`}
            testID={`${testID}-remove`}
            style={({ pressed }) => [styles.remove, pressed && { opacity: pressedOpacity }]}
          >
            <TrashIcon size={18} color={palette.onError} />
            <Text style={[font(800, 13), styles.removeText]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
              Remove
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Animated.View style={[{ transform: [{ translateX: swipe.x }] }, swipe.revealed && styles.front]}>
        {children}
        {/* While open, a tap on the row only closes it (never opens or adds the food). */}
        {swipe.open ? <Pressable style={StyleSheet.absoluteFill} onPress={swipe.close} accessible={false} testID={`${testID}-close`} /> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Square: only the list card's own corners round it (`clip` on FoodGroup).
  box: { overflow: 'hidden' },
  behind: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: palette.error, alignItems: 'flex-end' },
  remove: { width: PANEL, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 4 },
  removeText: { color: palette.onError },
  front: { backgroundColor: palette.card },
});

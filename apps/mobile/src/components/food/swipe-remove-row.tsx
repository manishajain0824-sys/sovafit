import { useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent } from 'react-native';
import { RowSwipeContext, type RowSwipeHost } from '@/components/log/set-table';
import { useReduceMotion } from '@/components/ui/button';
import { TrashIcon } from '@/components/ui/icons';
import { SWIPE_PANEL, SWIPE_RESTS, restsClosed, restsOpen, settlesTo } from '@/lib/row-swipe';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';

/** A row that has not moved for this long, with no finger on it, has stopped (ms). */
const STOPPED_MS = 150;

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
 * A Food list row that swipes left to a red "Remove" (approved drawing, 24 Dec). Tapping Remove takes the row off this
 * list at once; the screen shows Undo.
 *
 * The row is a native sideways scroll view, not the logger's PanResponder: Food > + is an iOS sheet, and the sheet's own
 * pull-down can't be told from JavaScript that a row has the finger, so a slightly slanted swipe dragged the whole page
 * (MJ, 24 Dec). iOS does settle a native scroll view against the sheet, and the row follows the finger from the start.
 */
export function SwipeRemoveRow({ name, onRemove, testID, children }: { name: string; onRemove: () => void; testID: string; children: ReactNode }) {
  const host = useContext(RowSwipeContext);
  const reduceMotion = useReduceMotion();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const x = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [open, setOpen] = useState(false);
  const isOpen = useRef(false);
  const dragging = useRef(false);
  const touching = useRef(false);
  const closing = useRef(false);
  const at = useRef(0);
  const stopped = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(stopped.current), []);

  const closeRow = (animated: boolean) => {
    isOpen.current = false;
    closing.current = true;
    setOpen(false);
    scroller.current?.scrollTo({ x: 0, animated });
    if (!animated) setRevealed(false);
  };
  const close = () => closeRow(!reduceMotion);
  const closeRef = useRef(close);
  closeRef.current = close;

  const restedAt = (rest: number) => {
    const nowOpen = restsOpen(rest);
    isOpen.current = nowOpen;
    setOpen(nowOpen);
    if (nowOpen) {
      closing.current = false;
      host?.opened(closeRef);
    }
  };
  // iOS snaps a row that is let go, but not one stopped by a touch on its way or moved without a drag (VoiceOver).
  const settle = () => {
    clearTimeout(stopped.current);
    if (dragging.current || touching.current) return;
    const to = closing.current ? (restsClosed(at.current) ? null : 0) : settlesTo(at.current);
    const rest = to ?? at.current;
    if (restsOpen(rest) !== isOpen.current) restedAt(rest);
    if (to !== null) scroller.current?.scrollTo({ x: to, animated: !reduceMotion });
    if (restsClosed(at.current)) {
      closing.current = false;
      setRevealed(false);
    }
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const settleSoon = () => {
    clearTimeout(stopped.current);
    stopped.current = setTimeout(() => settleRef.current(), STOPPED_MS);
  };
  const moved = (to: number) => {
    at.current = to;
    if (!restsClosed(to)) setRevealed(true);
    else if (!dragging.current) setRevealed(false);
    settleSoon();
  };
  const movedRef = useRef(moved);
  movedRef.current = moved;
  const onScroll = useMemo(
    () =>
      Animated.event<NativeScrollEvent>([{ nativeEvent: { contentOffset: { x } } }], {
        useNativeDriver: true,
        // Back at its edge with no finger on it: the red panel goes, so a screen reader can't land on a hidden Remove.
        listener: (e) => {
          movedRef.current(e.nativeEvent.contentOffset.x);
        },
      }),
    [x],
  );
  // Pulled right past its edge, the row stays put (it only ever moves left).
  const stay = x.interpolate({ inputRange: [-1, 0, 1], outputRange: [-1, 0, 0] });
  // The panel stands still at the right edge while the row slides off it.
  const panelStays = x.interpolate({ inputRange: [0, 1], outputRange: [-SWIPE_PANEL, 1 - SWIPE_PANEL], extrapolateLeft: 'clamp' });

  return (
    <View style={[styles.box, revealed && styles.behind]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onTouchStart={() => {
        touching.current = true;
        host?.touched?.(isOpen.current);
      }}
      onTouchEnd={() => {
        touching.current = false;
        settleSoon();
      }}
      onTouchCancel={() => {
        touching.current = false;
        settleSoon();
      }}
    >
      <Animated.ScrollView
        ref={scroller}
        horizontal
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        // Else a tap on the clock no longer scrolls the page to its top (iOS allows one such scroll view).
        scrollsToTop={false}
        keyboardShouldPersistTaps="handled"
        snapToOffsets={SWIPE_RESTS}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          dragging.current = true;
          closing.current = false;
          setRevealed(true);
        }}
        onScrollEndDrag={(e) => {
          dragging.current = false;
          const { contentOffset, targetContentOffset } = e.nativeEvent;
          restedAt(targetContentOffset?.x ?? contentOffset.x);
          if (restsClosed(contentOffset.x)) setRevealed(false);
          settleSoon();
        }}
        onMomentumScrollEnd={(e) => {
          at.current = e.nativeEvent.contentOffset.x;
          settleRef.current();
        }}
        contentContainerStyle={width ? { width: width + SWIPE_PANEL } : styles.full}
      >
        {revealed ? (
          <Animated.View style={[styles.panel, { left: width, transform: [{ translateX: panelStays }] }]}>
            <Pressable
              onPress={() => {
                closeRow(false);
                onRemove();
              }}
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
          </Animated.View>
        ) : null}
        <Animated.View style={[width ? { width } : styles.full, { transform: [{ translateX: stay }] }, revealed && styles.front]}>
          {children}
          {/* While open, a tap on the row only closes it (never opens or adds the food). */}
          {open ? <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} testID={`${testID}-close`} /> : null}
        </Animated.View>
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // Square: only the list card's own corners round it (`clip` on FoodGroup).
  box: { overflow: 'hidden' },
  full: { width: '100%' },
  behind: { backgroundColor: palette.error },
  panel: { position: 'absolute', top: 0, bottom: 0, width: SWIPE_PANEL, backgroundColor: palette.error },
  remove: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  removeText: { color: palette.onError },
  front: { backgroundColor: palette.card },
});

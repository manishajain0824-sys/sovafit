import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, Easing, Keyboard, StyleSheet, View, useWindowDimensions, type FlatList, type HostInstance, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { heldBubbleMaxHeight, heldScrollBy } from '@/lib/hold-layout';
import { HOLD_MS } from '@/lib/hold-motion-logic';
import { palette } from '@/theme/theme';
import { HoldMotion, createListMotion, holdProgress, useCellMotion } from './hold-motion';

// The chat list while one message is held (chat actions PR 9, pictures hold-1). The held row grows in place, with
// the reactions above the message and the actions under it, so the other messages move apart. Its cell is lifted
// above the others and carries one dimming layer far larger than itself, which covers the rest of the list evenly;
// the list clips it at its own edges (the header and the write box have their own, see HoldScrim in hold-menu.tsx).

// `held`: the message the menu is for. `shown`: the row still drawn held (also while the menu closes).
const HeldKey = createContext<{ held: string | null; shown: string | null }>({ held: null, shown: null });

type Row = { key: string };
/** What the list hands every cell (React Native's CellRendererProps, which it does not export by name). */
type CellProps<T> = { cellKey: string; index: number; item: T; children: ReactNode; style: StyleProp<ViewStyle> | undefined; onLayout?: ((e: LayoutChangeEvent) => void) | undefined; onFocusCapture?: ViewProps['onFocusCapture'] };

/**
 * Every cell of a chat list. The held one sits above the rest; the others can't be touched or read out meanwhile
 * (a tap on them closes the menu: see `frame` below).
 */
export function HoldCell<T extends Row>({ index, item, style, children, onLayout, onFocusCapture }: CellProps<T>) {
  const keys = useContext(HeldKey);
  const other = keys.held !== null && item.key !== keys.held;
  const held = keys.shown;
  const motion = useCellMotion(index, item.key);
  return (
    <View
      onLayout={(e) => {
        motion.onHeight(e.nativeEvent.layout.height);
        onLayout?.(e);
      }}
      {...(onFocusCapture ? { onFocusCapture } : {})}
      style={[style, item.key === held ? styles.heldCell : null]}
      pointerEvents={other ? 'none' : 'auto'}
      accessibilityElementsHidden={other}
      importantForAccessibility={other ? 'no-hide-descendants' : 'auto'}
    >
      <Animated.View style={motion.style}>{children}</Animated.View>
    </View>
  );
}

/** Behind the held row's own parts: the one dimming layer over the whole list. Taps pass through to `frame`. */
export function ListDim() {
  return <Animated.View pointerEvents="none" style={[styles.dim, { opacity: holdProgress }]} />;
}

const ignore = () => undefined;

/**
 * `heldKey`: the list key of the held row, or null. `actions` and `tray`: how many action rows it shows and whether
 * the reactions row is there, to size the message. Returns what to spread on the list's wrapper and the list itself.
 */
export function useHoldList<T extends Row>(heldKey: string | null, onClose: () => void, shape: { actions: number; tray: boolean }, cover: { top: number; bottom: number } = { top: 0, bottom: 0 }) {
  const listRef = useRef<FlatList<T>>(null);
  const frameRef = useRef<HostInstance>(null);
  const heldRef = useRef<HostInstance>(null);
  const offset = useRef(0);
  const [listHeight, setListHeight] = useState(0);
  const { fontScale } = useWindowDimensions();
  const open = heldKey !== null;
  // The last held row stays drawn until the menu has closed, with the shape it was opened with.
  const [last, setLast] = useState<{ key: string; shape: typeof shape } | null>(null);
  if (heldKey !== null && (last?.key !== heldKey || last.shape.actions !== shape.actions || last.shape.tray !== shape.tray)) setLast({ key: heldKey, shape });
  const shownKey = heldKey ?? last?.key ?? null;
  const drawn = heldKey !== null ? shape : (last?.shape ?? shape);
  const [motion] = useState(createListMotion);
  motion.heldKey = shownKey;
  motion.closing = !open && shownKey !== null;

  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (!open && !wasOpen.current) return;
    wasOpen.current = open;
    const run = Animated.timing(holdProgress, { toValue: open ? 1 : 0, duration: HOLD_MS, easing: open ? Easing.out((t: number) => Easing.cubic(t)) : Easing.in((t: number) => Easing.cubic(t)), useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished && !open) setLast(null);
    });
    return () => run.stop();
  }, [open]);
  // Leaving the screen with the menu open: the next one starts closed.
  useEffect(() => () => holdProgress.setValue(0), []);

  useEffect(() => {
    if (!open) return;
    Keyboard.dismiss();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore);
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [open, onClose]);

  /** Once the held row is laid out (and again when the list changes height): scroll just enough to show all of it. */
  const settle = useCallback(() => {
    frameRef.current?.measureInWindow((_x, listTop, _w, height) => {
      heldRef.current?.measureInWindow((_hx, heldTop, _hw, heldHeight) => {
        // The header and the write box float over the list: only what is between them shows.
        const by = heldScrollBy({ listTop: listTop + cover.top, listHeight: height - cover.top - cover.bottom, heldTop, heldHeight });
        // The list is upside down (newest at the bottom): a larger offset moves the chat down the screen.
        if (by !== 0) listRef.current?.scrollToOffset({ offset: Math.max(0, offset.current + by), animated: true });
      });
    });
  }, [cover.top, cover.bottom]);
  useEffect(() => {
    if (open && listHeight > 0) settle();
  }, [open, listHeight, settle]);

  const wrap = useCallback(
    (children: ReactNode) => (
      <HoldMotion.Provider value={motion}>
        <HeldKey.Provider value={{ held: heldKey, shown: shownKey }}>{children}</HeldKey.Provider>
      </HoldMotion.Provider>
    ),
    [motion, heldKey, shownKey],
  );

  return {
    /** Around the list: `wrap(<View {...frame}>…list…</View>)`. A tap anywhere but the held row's buttons closes the menu. */
    wrap,
    frame: {
      ref: frameRef,
      style: styles.frame,
      onLayout: (e: LayoutChangeEvent) => setListHeight(e.nativeEvent.layout.height),
      onStartShouldSetResponder: () => open,
      onResponderRelease: onClose,
    },
    list: {
      ref: listRef,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = e.nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: 16,
      scrollEnabled: !open,
      extraData: `${heldKey ?? ''}|${shownKey ?? ''}`,
      CellRendererComponent: HoldCell<T>,
    },
    /** Draw this row held (it outlasts `heldKey` while the menu closes). */
    shownKey,
    heldRef,
    onHeldLayout: settle,
    /** After my own send, never for incoming ones: offset 0 is the newest message (the list is upside down). */
    toNewest: () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
    heldMaxHeight: heldBubbleMaxHeight({ listHeight: listHeight - cover.top - cover.bottom, actions: drawn.actions, tray: drawn.tray, fontScale }),
  };
}

const FAR = 4000;

const styles = StyleSheet.create({
  frame: { flex: 1 },
  heldCell: { zIndex: 2, elevation: 2 },
  dim: { position: 'absolute', top: -FAR, bottom: -FAR, left: -FAR, right: -FAR, backgroundColor: palette.scrim },
});

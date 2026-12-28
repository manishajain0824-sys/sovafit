import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  SHEET_ENTER_MS,
  SHEET_EXIT_MS,
  sheetBottomPad,
  sheetMotion,
  sheetPulls,
  sheetReadyToEnter,
  sheetRowsAtTop,
} from '@/lib/bottom-sheet-motion';
import { palette } from '@/theme/theme';
import { Modal } from './app-modal';
import { useReduceMotion } from './button';

/**
 * The one shell for every transparent bottom sheet (polish audit A). The Modal itself does not animate: the themed
 * scrim fades in place over the whole screen (it never slides up with the sheet), and the sheet slides up ~220 ms on
 * top of it. With Reduce Motion both only fade. The sheet sits above the home indicator, is modal for VoiceOver (the
 * scrim is a sibling, not its parent) and closes with the two-finger escape, a tap on the scrim or, with
 * `dragToDismiss`, a swipe down. While it closes it keeps showing what it showed, so callers can clear their state at
 * once.
 */
export function BottomSheet({
  visible,
  onClose,
  children,
  sheetStyle,
  sheetTestID,
  scrimLabel = 'Close',
  scrimCloses = true,
  scrimTestID,
  dragToDismiss = false,
  bottomPad,
  floating = false,
  onShow,
  onDismiss,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  /** The sheet's surface: fill, corners, edge, padding, max height. */
  sheetStyle?: StyleProp<ViewStyle>;
  sheetTestID?: string;
  scrimLabel?: string;
  /** false: a tap on the dimmed screen does nothing (AMRAP's Edit reps sheet: only X or Done close it). */
  scrimCloses?: boolean;
  scrimTestID?: string;
  /**
   * Swipe down to close (sheets with a grab bar): anywhere on the sheet, or 'handle' for only the strip at its top
   * (a sheet whose content scrolls up and down, so a drag there still scrolls).
   */
  dragToDismiss?: boolean | 'handle';
  /** Room under the content: the home-indicator inset plus `extra`, at least `min`. */
  bottomPad?: { min?: number; extra?: number };
  /** The children place themselves (the iPad menu popover): no bottom sheet, fade only. */
  floating?: boolean;
  onShow?: () => void;
  /** Runs once the sheet is fully gone, so another sheet, screen or alert can open then (iOS can't while it closes). */
  onDismiss?: () => void;
}) {
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const motion = sheetMotion(reduceMotion, floating);
  const [mounted, setMounted] = useState(visible);
  // Null until measured: the slide starts from the sheet's own height.
  const [height, setHeight] = useState<number | null>(null);
  const ready = sheetReadyToEnter(floating, height);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;

  // While it closes it keeps showing the last content (callers null their state at once).
  const shown = useRef<ReactNode>(children);
  if (visible) shown.current = children;

  useEffect(() => {
    if (visible && !mounted) {
      setMounted(true);
      return;
    }
    if (!mounted || (visible && !ready)) return;
    if (visible) drag.setValue(0);
    const run = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? SHEET_ENTER_MS : SHEET_EXIT_MS,
      easing: visible ? Easing.out((t: number) => Easing.cubic(t)) : Easing.in((t: number) => Easing.cubic(t)),
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (!finished || visible) return;
      setMounted(false);
      setHeight(null);
      // iOS calls the Modal's onDismiss once it has gone; Android has no such callback.
      if (Platform.OS !== 'ios') onDismissRef.current?.();
    });
    return () => run.stop();
  }, [visible, mounted, ready, progress, drag]);

  const close = useRef(onClose);
  close.current = onClose;
  const reduce = useRef(reduceMotion);
  reduce.current = reduceMotion;
  const pulls = useMemo(
    () =>
      // The rule (claims at touch start; why: lib/bottom-sheet-motion.ts) is shared by the whole-sheet and the strip
      // pull; `rows` is the pull of the scrolling rows inside a whole-sheet pull (SheetScrollView below).
      sheetPulls({
        follow: (offset) => drag.setValue(offset),
        close: () => close.current(),
        settle: () => (reduce.current ? drag.setValue(0) : Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start()),
        reduceMotion: () => reduce.current,
      }),
    [drag],
  );
  const pan = useMemo(() => PanResponder.create(pulls.sheet), [pulls]);

  const translateY = useMemo(
    () => Animated.add(motion.slide ? progress.interpolate({ inputRange: [0, 1], outputRange: [height ?? window.height, 0] }) : 0, drag),
    [motion.slide, progress, height, window.height, drag],
  );
  const sheetMove = { opacity: motion.fadeSheet ? progress : 1, transform: [{ translateY }] };
  const modal = { accessibilityViewIsModal: true, onAccessibilityEscape: onClose } as const;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} onShow={onShow} onDismiss={onDismiss}>
      {/* Taps stop while it closes: what is left on screen is only the picture of the last content. */}
      <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'box-none' : 'none'}>
        <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]}>
          {/* Hidden from VoiceOver: the sheet is modal (escape gesture) and has its own close, so no second "Close". */}
          <Pressable style={StyleSheet.absoluteFill} onPress={scrimCloses ? onClose : undefined} accessibilityElementsHidden importantForAccessibility="no" accessibilityLabel={scrimLabel} testID={scrimTestID} />
        </Animated.View>
        {floating ? (
          <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: progress }]} {...modal}>
            {shown.current}
          </Animated.View>
        ) : (
          <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.bottom, { paddingTop: Math.max(0, insets.top) }]}>
            <Animated.View
              testID={sheetTestID}
              onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
              {...(dragToDismiss === true ? pan.panHandlers : null)}
              style={[dragToDismiss === true ? styles.fit : null, sheetStyle, { paddingBottom: sheetBottomPad(insets.bottom, bottomPad) }, sheetMove]}
              {...modal}
            >
              <RowsPull.Provider value={dragToDismiss === true ? pulls.rows : null}>{shown.current}</RowsPull.Provider>
              {dragToDismiss === 'handle' ? <View {...pan.panHandlers} style={styles.handleZone} accessibilityElementsHidden importantForAccessibility="no" /> : null}
            </Animated.View>
          </View>
        )}
      </View>
    </Modal>
  );
}

/** The rows' pull of the BottomSheet around (lib/bottom-sheet-motion.ts sheetPulls); none outside a whole-sheet pull. */
const RowsPull = createContext<ReturnType<typeof sheetPulls>['rows'] | null>(null);

/**
 * The vertical ScrollView for the rows of a sheet with the whole-sheet pull (`dragToDismiss`): the rows scroll while
 * there is more to see, and a pull down closes the sheet only when they are at their top. Its pull sits on a view
 * INSIDE the scroll view, around the rows (`contentContainerStyle` styles that view): on Fabric iOS a scroll view will
 * not scroll while a view around it holds the touch, and the sheet's own pull holds it from its start. No rubber band
 * at the top, so a pull down there moves the sheet, not the rows. Anywhere else it is a plain ScrollView.
 */
export function SheetScrollView({ contentContainerStyle, onScroll, onTouchStart, children, ...rest }: Omit<ScrollViewProps, 'horizontal'>) {
  const rowsPull = useContext(RowsPull);
  const top = useRef(true);
  const rows = useMemo(() => (rowsPull ? rowsPull(() => top.current) : null), [rowsPull]);
  const pan = useMemo(() => (rows ? PanResponder.create(rows) : null), [rows]);
  if (!rows || !pan) {
    return (
      <ScrollView {...rest} onScroll={onScroll} onTouchStart={onTouchStart} contentContainerStyle={contentContainerStyle}>
        {children}
      </ScrollView>
    );
  }
  return (
    <ScrollView
      {...rest}
      bounces={false}
      scrollEventThrottle={16}
      onScroll={(e) => {
        top.current = sheetRowsAtTop(e.nativeEvent.contentOffset.y);
        onScroll?.(e);
      }}
      onTouchStart={(e) => {
        rows.onRowsTouchStart();
        onTouchStart?.(e);
      }}
    >
      <View style={contentContainerStyle} {...pan.panHandlers}>
        {children}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // A whole-sheet pull sheet never grows past the screen: its rows (SheetScrollView) scroll instead.
  fit: { flexShrink: 1 },
  // One themed dim for every sheet (design tokens: Light and Dark each have their own strength).
  scrim: { backgroundColor: palette.scrim },
  bottom: { justifyContent: 'flex-end' },
  // Over the grab bar, above the sheet's header row (its close button stays tappable).
  handleZone: { position: 'absolute', top: 0, left: 0, right: 0, height: 24 },
});

import { createContext, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type HostInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useScrollToTop } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { needsReveal } from '@/lib/needs-reveal';
import { contentMaxWidth, palette, space } from '@/theme/theme';
import { Divider } from '@/components/ui/divider';
import { statusScrimShown } from './status-scrim';
import { ToastLayer } from '@/components/ui/toast';
import { toastBottom } from '@/components/ui/toast-logic';

const PAD = space[6];
/** Room left above a focused field, so the label line above it stays visible too (build 13 review: 16 pt cut it). */
const ABOVE_FOCUSED = space[10];

type RevealField = (field: RefObject<HostInstance | null>) => void;
const RevealContext = createContext<RevealField>(() => undefined);
const ShowContext = createContext<RevealField>(() => undefined);

type LockScroll = (locked: boolean) => void;
const ScrollLockContext = createContext<LockScroll>(() => undefined);

/**
 * Lets a control hold the surrounding Screen still while a finger drags over it (the reaction bubble's
 * press-and-slide): iOS would otherwise start scrolling and cancel the touch.
 */
export function useScrollLock(): LockScroll {
  return useContext(ScrollLockContext);
}

/** What a page inside the Screen may ask of its scrolling content (the recipe editor's steps). */
export type ScreenScroll = { offset: (this: void) => number; toTop: (this: void) => void };

/** Lets a field ask the surrounding Screen to scroll it into view when it gains focus. */
export function useRevealOnFocus(): RevealField {
  return useContext(RevealContext);
}

/** Lets a message ask the surrounding Screen to scroll to it, only when it is out of view (at large text, above the button). */
export function useShowInScreen(): RevealField {
  return useContext(ShowContext);
}

/** Tapping the tab you are already on scrolls its content to the top (React Navigation's tabPress). A component, so only tab screens need a navigator. */
function ScrollToTopOnTabPress({ scrollRef }: { scrollRef: Parameters<typeof useScrollToTop>[0] }) {
  useScrollToTop(scrollRef);
  return null;
}

/**
 * Screen frame: safe area, white background, 16 pt side gutter, keyboard avoidance.
 * Content scrolls, so large Dynamic Type sizes reflow instead of being cut off. A focused field is
 * scrolled near the top, so the next field stays visible above the keyboard.
 */
export function Screen({
  children,
  centred = false,
  inTabs = false,
  refreshing,
  onRefresh,
  onScrollBegin,
  footer,
  footerLine = true,
  header,
  inSheet = false,
  backdrop,
  bleedTop = false,
  maxWidth,
  toast,
  scroll,
}: {
  children: ReactNode;
  centred?: boolean;
  /** Inside the tab bar, which already keeps clear of the home indicator. */
  inTabs?: boolean;
  /** Pull to refresh, when both are given. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Called when the client starts to drag the content (e.g. to close something left open). */
  onScrollBegin?: () => void;
  /**
   * Pinned under the scrolling content and above the keyboard: a sticky Start button, a comment box. It sits in the
   * same centred column as the content and keeps clear of the home indicator (iOS drops that inset while the
   * keyboard is up, since the keyboard covers it).
   */
  footer?: ReactNode;
  /** The hairline above the footer; off where the mockup draws the footer straight on the page (Shopping list). */
  footerLine?: boolean;
  /**
   * Pinned above the scrolling content: a sheet's title and close button, so they stay in view while the keyboard
   * is up and the body scrolls (build 13 review, New meal). Same centred column as the content.
   */
  header?: ReactNode;
  /**
   * Shown as an iOS page sheet (presentation: 'modal'). KeyboardAvoidingView measures from the sheet's top, not the
   * screen's, and leaves a footer under the keyboard; here the content is lifted by the keyboard's own height instead.
   */
  inSheet?: boolean;
  /**
   * Drawn full width behind the top of the content and up under the status bar (Today's hero photo). It scrolls with
   * the content; the content then starts just under the status bar.
   */
  backdrop?: ReactNode;
  /**
   * Content starts at the very top, under the status bar and with no top padding (a full-width hero photo). The
   * content then keeps its own items clear of the status bar.
   */
  bleedTop?: boolean;
  /** A wider centred column than contentMaxWidth (Today and the workout summary on iPad: tabletColumnMaxWidth). */
  maxWidth?: number;
  /**
   * A Toast, floated over the bottom of the content above the tab bar, footer or home indicator, so showing it never
   * moves the content (audit D1).
   */
  toast?: ReactNode;
  /** Filled while the Screen is shown: how far the content is scrolled, and back to its top at once (no animation). */
  scroll?: RefObject<ScreenScroll | null>;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  useImperativeHandle(scroll, () => ({ offset: () => offset.current, toTop: () => scrollRef.current?.scrollTo({ y: 0, animated: false }) }), []);
  // The bottom inset is room inside the scrolling content, not a fixed strip under it, so content scrolls under
  // the home indicator instead of being cut off by a white band, and still clears it at the end.
  const insets = useSafeAreaInsets();
  const bottomInset = insets.bottom;
  const columnRef = useRef<HostInstance>(null);
  const column = [styles.column, maxWidth !== undefined && { maxWidth }];
  const focused = useRef<RefObject<HostInstance | null> | null>(null);

  const scrollTo = useCallback((field: RefObject<HostInstance | null>) => {
    const column = columnRef.current;
    if (!field.current || !column) return;
    field.current.measureLayout(column, (_x, y) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y + PAD - ABOVE_FOCUSED), animated: true });
    });
  }, []);

  const reveal = useCallback<RevealField>(
    (field) => {
      focused.current = field;
      scrollTo(field);
    },
    [scrollTo],
  );

  const showInScreen = useCallback<RevealField>(
    (thing) => {
      const area = scrollRef.current;
      if (!thing.current || !area) return;
      thing.current.measureInWindow((_x, y, _w, height) => {
        area.measureInWindow((_ax, areaY, _aw, areaHeight) => {
          if (needsReveal({ y, height }, { y: areaY, height: areaHeight })) scrollTo(thing);
        });
      });
    },
    [scrollTo],
  );

  // The keyboard shrinks the scroll area after focus; scroll again once it is fully shown.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => focused.current && scrollTo(focused.current));
    const hide = Keyboard.addListener('keyboardDidHide', () => (focused.current = null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [scrollTo]);

  // On iOS the keyboard covers the home indicator, so a footer drops its bottom inset while the keyboard is up.
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const hasFooter = Boolean(footer);
  useEffect(() => {
    if (!hasFooter && !inSheet) return;
    if (Platform.OS === 'android') {
      // Android (edge to edge) doesn't shrink the window for the keyboard and has no keyboardWill* events: pad by the
      // keyboard's height once it is up, so a footer (Post, Save) stays above it (the Android emulator check, 1 Dec
      // 2026). The footer keeps its bottom inset: Android's keyboard sits above the navigation bar, not over it.
      const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
      const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
      return () => {
        show.remove();
        hide.remove();
      };
    }
    if (Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', (e) => {
      setKeyboardUp(true);
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardWillHide', () => {
      setKeyboardUp(false);
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [hasFooter, inSheet]);

  const underStatusBar = Boolean(backdrop) || bleedTop;
  const [scrolled, setScrolled] = useState(false);
  const watchScroll = Boolean(scroll) || (Platform.OS === 'android' && underStatusBar);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = Math.max(0, e.nativeEvent.contentOffset.y);
    setScrolled(offset.current > 0);
  };

  const value = useMemo(() => reveal, [reveal]);
  const [scrollLocked, setScrollLocked] = useState(false);

  return (
    <RevealContext.Provider value={value}>
    <ShowContext.Provider value={showInScreen}>
    <ScrollLockContext.Provider value={setScrollLocked}>
      <SafeAreaView style={styles.fill} edges={backdrop || bleedTop ? ['left', 'right'] : ['top', 'left', 'right']}>
        <KeyboardAvoidingView
          style={[styles.fill, (inSheet || Platform.OS === 'android') && { paddingBottom: keyboardHeight }]}
          behavior={Platform.OS === 'ios' && !inSheet ? 'padding' : undefined}
        >
          {header ? (
            <View style={[styles.header, inSheet && styles.headerInSheet]}>
              <View style={column}>{header}</View>
            </View>
          ) : null}
          {inTabs ? <ScrollToTopOnTabPress scrollRef={scrollRef} /> : null}
          {/* The toast floats over the bottom of the scrolling content, so showing it never moves anything. */}
          <View style={styles.fill}>
            <ScrollView
              ref={scrollRef}
              style={styles.fill}
              contentContainerStyle={[
                styles.content,
                !inTabs && { paddingBottom: PAD + (footer ? 0 : bottomInset) },
                centred && styles.centred,
                backdrop ? { paddingTop: insets.top + space[1] } : null,
                bleedTop && styles.bleedTop,
                header ? styles.underHeader : null,
              ]}
              scrollEnabled={!scrollLocked}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={onScrollBegin}
              {...(watchScroll ? { onScroll, scrollEventThrottle: 16 } : null)}
              refreshControl={
                onRefresh ? (
                  <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} tintColor={palette.ink} />
                ) : undefined
              }
            >
              {backdrop ? (
                <View pointerEvents="none" style={styles.backdrop}>
                  {backdrop}
                </View>
              ) : null}
              <View ref={columnRef} style={column}>
                {children}
              </View>
            </ScrollView>
            {toast ? <ToastLayer bottom={toastBottom({ inTabs, hasFooter, bottomInset })}>{toast}</ToastLayer> : null}
          </View>
          {footer ? (
            <View style={[styles.footer, { paddingBottom: space[3] + (inTabs || keyboardUp ? 0 : bottomInset) }]}>
              {footerLine ? <Divider edge="top" /> : null}
              <View style={column}>{footer}</View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
        {statusScrimShown(Platform.OS, underStatusBar, scrolled ? 1 : 0) ? <View pointerEvents="none" style={[styles.statusScrim, { height: insets.top }]} /> : null}
      </SafeAreaView>
    </ScrollLockContext.Provider>
    </ShowContext.Provider>
    </RevealContext.Provider>
  );
}

/** How far from the end (in screen heights) the next page is asked for, so it is there before the bottom is reached. */
const END_REACHED_SCREENS = 1.5;

/**
 * A tab screen that is one long list (the community feed): the same frame as Screen (safe area, centred column, padding,
 * pull to refresh, a second tab press scrolls to the top, the scroll lock for press-and-slide controls), but the rows
 * are recycled like the chats' lists, so only the rows near the screen are drawn. `header` scrolls with the rows.
 */
export function ListScreen<T>({
  data,
  keyOf,
  renderRow,
  header,
  footer,
  rowGap,
  refreshing,
  onRefresh,
  onEndReached,
  testID,
}: {
  data: readonly T[];
  keyOf: (row: T) => string;
  renderRow: (row: T) => ReactNode;
  header: ReactNode;
  /** Under the last row: the loading shapes, or the line that the next page failed. */
  footer?: ReactNode;
  rowGap: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  onEndReached?: () => void;
  testID?: string;
}) {
  const listRef = useRef<FlatList<T>>(null);
  const [scrollLocked, setScrollLocked] = useState(false);
  const renderItem = useCallback(({ item }: { item: T }) => <View style={styles.listRow}>{renderRow(item)}</View>, [renderRow]);
  const separator = useCallback(() => <View style={{ height: rowGap }} />, [rowGap]);
  return (
    <ScrollLockContext.Provider value={setScrollLocked}>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <ScrollToTopOnTabPress scrollRef={listRef} />
        <FlatList
          ref={listRef}
          testID={testID}
          style={styles.fill}
          contentContainerStyle={styles.listContent}
          data={data}
          keyExtractor={keyOf}
          renderItem={renderItem}
          ItemSeparatorComponent={separator}
          ListHeaderComponent={<View style={[styles.listRow, { marginBottom: rowGap }]}>{header}</View>}
          ListFooterComponent={footer ? <View style={[styles.listRow, { marginTop: rowGap }]}>{footer}</View> : undefined}
          scrollEnabled={!scrollLocked}
          keyboardShouldPersistTaps="handled"
          onEndReached={onEndReached}
          onEndReachedThreshold={END_REACHED_SCREENS}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={7}
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} tintColor={palette.ink} /> : undefined}
        />
      </SafeAreaView>
    </ScrollLockContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: space[4], paddingVertical: PAD },
  centred: { justifyContent: 'center' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0 },
  statusScrim: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: palette.bg },
  bleedTop: { paddingTop: 0 },
  header: { alignItems: 'center', paddingHorizontal: space[4], paddingTop: PAD, paddingBottom: space[3], backgroundColor: palette.bg },
  // In a bottom sheet the grabber sits 10 pt below the sheet's top edge (mockup v19 screen 3).
  headerInSheet: { paddingTop: 10 },
  underHeader: { paddingTop: space[3] },
  footer: { alignItems: 'center', paddingHorizontal: space[4], paddingTop: space[3], backgroundColor: palette.bg },
  column: { width: '100%', maxWidth: contentMaxWidth, gap: space[6] },
  listContent: { flexGrow: 1, paddingHorizontal: space[4], paddingVertical: PAD },
  listRow: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
});

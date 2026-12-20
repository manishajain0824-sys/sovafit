import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  findNodeHandle,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type HostInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { REACTIONS, type ReactionKey } from '@caltracker/shared';
import { useReduceMotion } from '@/components/ui/button';
import { CloseIcon } from '@/components/ui/icons';
import { useScrollLock } from '@/components/ui/screen';
import {
  BUBBLE,
  HOLD_MS,
  bubbleItemLabel,
  bubbleLayout,
  bubbleRelease,
  emojiIndexAt,
  movedTooFar,
  type BubbleLayout,
  type Point,
} from '@/lib/reaction-bubble-logic';
import { withPressed } from '@/theme/pressed';
import { palette, pressedOpacity } from '@/theme/theme';
import { floatingTrayStyle } from '@/components/ui/painter-community';
import { useTheme } from '@/theme/use-theme';

// LinkedIn-style reactions (RB1–RB3, build 13). The bubble is drawn by one host over the whole app (not a Modal), so
// the finger that opened it keeps its touch and can slide across the emojis.

const BORDER = 1.5;
const ignore = () => undefined;
const haptic = {
  open: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore),
  tick: () => void Haptics.selectionAsync().catch(ignore),
  pick: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ignore),
};

type Shown = {
  layout: BubbleLayout;
  mine: ReadonlySet<ReactionKey>;
  hovered: number | null;
  /** Opened from VoiceOver ("React…"): focus moves in and a × closes it. */
  a11y: boolean;
  onPick: (key: ReactionKey) => void;
  onClose: () => void;
};

type Host = {
  show: (s: Shown) => void;
  hover: (index: number | null) => void;
  hide: () => void;
};

const HostContext = createContext<Host | null>(null);

/** Draws the reaction bubble above every screen. Wraps the signed-in app. */
export function ReactionBubbleProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const host = useMemo<Host>(
    () => ({
      show: setShown,
      hover: (index) => setShown((s) => (s && s.hovered !== index ? { ...s, hovered: index } : s)),
      hide: () => setShown(null),
    }),
    [],
  );
  return (
    <HostContext.Provider value={host}>
      <View style={styles.fill}>
        {children}
        {shown ? <Bubble shown={shown} /> : null}
      </View>
    </HostContext.Provider>
  );
}

function Bubble({ shown }: { shown: Shown }) {
  const { radius, scheme } = useTheme();
  const reduceMotion = useReduceMotion();
  const pop = useRef(new Animated.Value(0)).current;
  const first = useRef<HostInstance>(null);
  const { layout, mine, hovered, a11y, onPick, onClose } = shown;

  useEffect(() => {
    // Pops to 106% and settles (keyframes, RB2); Reduce Motion: a 150 ms fade only.
    const anim = reduceMotion
      ? Animated.timing(pop, { toValue: 1, duration: 150, useNativeDriver: true })
      : Animated.sequence([
          Animated.timing(pop, { toValue: 1.06, duration: 90, useNativeDriver: true }),
          Animated.timing(pop, { toValue: 1, duration: 90, useNativeDriver: true }),
        ]);
    anim.start();
    return () => anim.stop();
  }, [pop, reduceMotion]);

  useEffect(() => {
    if (!a11y) return;
    const t = setTimeout(() => {
      const tag = first.current ? findNodeHandle(first.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, 300);
    return () => clearTimeout(t);
  }, [a11y]);

  const opacity = pop.interpolate({ inputRange: [0, 1, 1.06], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const scale = reduceMotion ? 1 : pop.interpolate({ inputRange: [0, 1, 1.06], outputRange: [0.9, 1, 1.06] });
  const width = BUBBLE.width + (a11y ? BUBBLE.item + BUBBLE.itemGap : 0);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Tap outside closes, with no change. No dimming (like the Library menu). */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} testID="reaction-bubble-outside" />
      <Animated.View
        testID="reaction-bubble"
        accessibilityViewIsModal
        // VoiceOver's two-finger scrub closes it, with no change.
        onAccessibilityEscape={onClose}
        style={[
          styles.bubble,
          floatingTrayStyle(scheme),
          {
            left: layout.left,
            top: layout.top,
            width,
            height: BUBBLE.height,
            borderRadius: radius.pill,
            // The 1.5 pt outline sits inside the padding, so each emoji keeps a full 44 pt target.
            padding: BUBBLE.padding - BORDER,
            gap: BUBBLE.itemGap,
            opacity,
            transform: [{ scale }],
          },
        ]}
      >
        {REACTIONS.map((r, i) => {
          return (
            <BubbleItem
              key={r.key}
              itemRef={i === 0 ? first : undefined}
              reaction={r}
              index={i}
              isMine={mine.has(r.key)}
              isHovered={hovered === i}
              dimmed={hovered !== null && hovered !== i}
              reduceMotion={reduceMotion}
              onPress={() => {
                haptic.pick();
                onPick(r.key);
              }}
            />
          );
        })}
        {a11y ? (
          <Pressable testID="bubble-close" accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={withPressed([styles.item, { borderRadius: radius.pill }])}>
            <CloseIcon size={16} />
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** One emoji in the tray: the held one springs up to 1.4x (and lifts), the others dim a little and stay put. */
function BubbleItem({
  itemRef,
  reaction: r,
  index,
  isMine,
  isHovered,
  dimmed,
  reduceMotion,
  onPress,
}: {
  itemRef?: RefObject<HostInstance | null>;
  reaction: (typeof REACTIONS)[number];
  index: number;
  isMine: boolean;
  isHovered: boolean;
  dimmed: boolean;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const { text, radius } = useTheme();
  const grow = useRef(new Animated.Value(isHovered ? 1 : 0)).current;
  const lift = isHovered && !reduceMotion;
  useEffect(() => {
    const to = lift ? 1 : 0;
    if (reduceMotion) grow.setValue(to);
    else Animated.spring(grow, { toValue: to, useNativeDriver: true, speed: 30, bounciness: 8 }).start();
  }, [grow, lift, reduceMotion]);
  const scale = grow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] });
  const translateY = grow.interpolate({ inputRange: [0, 1], outputRange: [0, -12] });
  return (
    <Pressable
      ref={itemRef}
      testID={`bubble-${r.key}`}
      accessibilityRole="button"
      accessibilityState={{ selected: isMine }}
      accessibilityLabel={`${bubbleItemLabel(r, isMine)}, ${index + 1} of ${REACTIONS.length}`}
      onPress={onPress}
      style={({ pressed }) => [styles.item, { borderRadius: radius.pill }, isMine && styles.mine, pressed && { opacity: pressedOpacity }]}
    >
      <Animated.View style={[styles.itemInner, { opacity: dimmed ? 0.6 : 1, transform: [{ translateY }, { scale }] }]}>
        {isHovered ? (
          // Wider than the 44 pt item and centred on it, so the word never wraps ("Hear/t"); the label's place is unchanged.
          <View style={styles.nameWrap} pointerEvents="none">
            <View style={[styles.name, { borderRadius: radius.pill }]}>
              <Text style={[text('caption'), styles.nameText]} numberOfLines={1} allowFontScaling={false}>
                {r.label[0].toUpperCase() + r.label.slice(1)}
              </Text>
            </View>
          </View>
        ) : null}
        {/* The emoji sits in a fixed 44 pt target, so it keeps its size at any text setting (it grew past the box and was cut off). */}
        <Text style={styles.emoji} allowFontScaling={false}>{r.emoji}</Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * What opens the bubble: the post's "+" chip (reaction-row) and a comment's "React" / smiley (reactions.tsx). A quick
 * tap runs `onTap` (every caller opens the bubble with it); press and hold (0.35 s) opens it anchored here, and sliding
 * the finger across picks an emoji on letting go. VoiceOver gets a "React…" action that opens it too. Each emoji
 * toggles the viewer's reaction (several per person).
 */
export function ReactionTrigger({
  mine,
  onTap,
  onPick,
  children,
  style,
  testID,
  accessibilityLabel,
  accessibilityHint,
  avoidRef,
}: {
  mine: ReadonlySet<ReactionKey>;
  onTap: (open: () => void) => void;
  onPick: (key: ReactionKey) => void;
  children: ReactNode;
  style: StyleProp<ViewStyle>;
  testID: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** A comment's own box: the bubble sits above it (or below, with no room) so it never covers the comment's words. */
  avoidRef?: RefObject<HostInstance | null>;
}) {
  const host = useContext(HostContext);
  const lockScroll = useScrollLock();
  const insets = useSafeAreaInsets();
  const view = useWindowDimensions();
  const ref = useRef<HostInstance>(null);
  const [pressed, setPressed] = useState(false);
  const g = useRef({ start: { x: 0, y: 0 }, timer: null as ReturnType<typeof setTimeout> | null, open: false, cancelled: false, slid: false, hovered: null as number | null, layout: null as BubbleLayout | null });

  const close = useCallback(
    (refocus: boolean) => {
      g.current.open = false;
      g.current.layout = null;
      host?.hide();
      if (refocus) {
        const tag = ref.current ? findNodeHandle(ref.current) : null;
        if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
      }
    },
    [host],
  );

  const open = useCallback(
    (a11y: boolean) => {
      const node = ref.current;
      if (!host || !node) return;
      node.measureInWindow((x, y, width, height) => {
        const show = (avoid?: { y: number; height: number }) => {
        const layout = bubbleLayout({ x, y, width, height }, { width: view.width, height: view.height, safeTop: insets.top, safeBottom: insets.bottom }, avoid);
        g.current.open = true;
        g.current.layout = layout;
        g.current.hovered = null;
        haptic.open();
        host.show({
          layout,
          mine,
          hovered: null,
          a11y,
          onPick: (key) => {
            close(a11y);
            onPick(key);
          },
          onClose: () => close(a11y),
        });
        };
        const box = avoidRef?.current;
        if (box) box.measureInWindow((_x, ay, _w, ah) => show({ y: ay, height: ah }));
        else show();
      });
    },
    [host, avoidRef, view.width, view.height, insets.top, insets.bottom, mine, onPick, close],
  );

  // Closes on leaving the screen.
  useEffect(() => () => {
    if (g.current.timer) clearTimeout(g.current.timer);
    if (g.current.open) host?.hide();
  }, [host]);

  const point = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
  const end = () => {
    if (g.current.timer) clearTimeout(g.current.timer);
    g.current.timer = null;
    setPressed(false);
    lockScroll(false);
  };

  return (
    <View
      ref={ref}
      testID={testID}
      style={[style, pressed && { opacity: pressedOpacity }]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityActions={[{ name: 'activate' }, { name: 'react', label: 'React…' }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => {
        if (e.nativeEvent.actionName === 'activate') onTap(() => open(true));
        else if (e.nativeEvent.actionName === 'react') open(true);
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        const s = g.current;
        s.start = point(e);
        s.cancelled = false;
        s.slid = false;
        setPressed(true);
        // Once the bubble is open, the feed is held still so a slide doesn't scroll it.
        s.timer = setTimeout(() => {
          s.timer = null;
          if (s.cancelled) return;
          lockScroll(true);
          setPressed(false);
          open(false);
        }, HOLD_MS);
      }}
      onResponderMove={(e) => {
        const s = g.current;
        const p = point(e);
        if (movedTooFar(s.start, p)) s.slid = true;
        if (!s.open || !s.layout) {
          if (s.slid && s.timer) {
            s.cancelled = true;
            end();
          }
          return;
        }
        const hovered = emojiIndexAt(p, s.layout);
        if (hovered !== s.hovered) {
          s.hovered = hovered;
          if (hovered !== null) haptic.tick();
          host?.hover(hovered);
        }
      }}
      onResponderRelease={() => {
        const s = g.current;
        const wasTimer = s.timer !== null;
        end();
        if (s.cancelled) return;
        if (!s.open) {
          if (wasTimer) onTap(() => open(false));
          return;
        }
        const action = bubbleRelease({ hovered: s.hovered, slid: s.slid });
        if (action.kind === 'pick') {
          const key = REACTIONS[action.index].key;
          haptic.pick();
          close(false);
          onPick(key);
        } else if (action.kind === 'close') {
          close(false);
        } else {
          host?.hover(null);
        }
      }}
      // Before the bubble opens the feed may take the touch to scroll; after, the finger stays with the bubble.
      onResponderTerminationRequest={() => !g.current.open}
      onResponderTerminate={() => {
        g.current.cancelled = true;
        end();
        if (g.current.open) close(false);
      }}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Card colour, a 1.5 pt line and a soft shadow: it floats over the feed (RB2 note 6).
  bubble: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: BORDER,
  },
  item: { width: BUBBLE.item, height: BUBBLE.item, alignItems: 'center', justifyContent: 'center' },
  // Your current reaction(s): the mine fill and a copper ring.
  mine: { backgroundColor: palette.mine, borderWidth: 1.5, borderColor: palette.brand },
  itemInner: { width: BUBBLE.item, height: BUBBLE.item, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 26 },
  // 120 pt wide, centred on the item; the pill inside sizes to its text and stays on one line.
  nameWrap: { position: 'absolute', top: -26, left: (BUBBLE.item - 120) / 2, width: 120, alignItems: 'center' },
  name: { paddingHorizontal: 8, paddingVertical: 1, backgroundColor: palette.selected },
  nameText: { color: palette.onSelected },
});

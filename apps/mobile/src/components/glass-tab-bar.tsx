import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { BottomTabBar, type BottomTabBarProps } from 'expo-router/js-tabs';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useReduceMotion, useReduceTransparencySetting } from '@/components/ui/button';
import { BUBBLE_PRESS, bubbleKind, bubblePose, claimsTabDrag, releaseTab, type BubbleKind, type TabStrip } from '@/lib/tab-drag';
import { fontFamilyFor } from '@/theme/fonts';
import { TAB_LENS_RIM, TAB_LENS_TINT } from '@/theme/tab-lens';
import { useTheme } from '@/theme/use-theme';

/**
 * The tab bar with a bubble you can drag across it (drawing of 31 Dec, approved "exactly as drawn",
 * ~/sovafit-ops/feedback/2026-12-31-glass-tab-bar). The stock bar is drawn untouched inside, so taps, badges, the
 * screen-reader buttons, test ids and the tabPress listeners stay exactly as before; a sideways drag takes the touch
 * from the button under the finger, a bubble follows the finger, and lifting it on a tab opens that tab with the same
 * tabPress event a tap sends. Lifting it above the bar cancels. Rules (sizes, stretch, which tab is lit): lib/tab-drag.ts.
 * - iOS 26 and later: Apple's liquid glass lens, inking what is under it in the accent colour, a little magnified.
 * - Older iPhones and Android: a soft highlight behind the tabs (tabBarBackground: TabBubbleBackdrop), no magnifying.
 * - Reduce Transparency (iOS 26): a solid outlined pill behind the tabs. Reduce Motion: no grow, stretch or slide.
 */

/** What the tabs show during a drag: `lit` (by route name) null = as usual (the open tab); `marks` false hides the active mark. */
export interface TabDragView {
  marks: boolean;
  lit: ((routeName: string) => boolean) | null;
}
const RESTING: TabDragView = { marks: true, lit: null };
const TabDragContext = createContext<TabDragView>(RESTING);
export const useTabDrag = (): TabDragView => useContext(TabDragContext);

interface Bubble {
  kind: BubbleKind;
  left: Animated.AnimatedInterpolation<number> | Animated.Value;
  top: Animated.AnimatedInterpolation<number> | Animated.Value;
  width: Animated.AnimatedInterpolation<number> | Animated.Value;
  height: Animated.AnimatedInterpolation<number> | Animated.Value;
  opacity: Animated.Value;
}
const BubbleContext = createContext<Bubble | null>(null);

/** The lens magnifies a little while dragging (none with Reduce Motion) and as it lifts. */
const LENS_ZOOM = 1.07;
const LIFT_ZOOM = 1.02;
const FADE_MS = 220;
/** Where the icon and label sit in a tab (the stock tab's 5 pt padding, the icon slot, the label): the bubble's middle. */
const ITEM_PAD = 5;
const ITEM_MIDDLE = 22;

export function GlassTabBar(props: BottomTabBarProps) {
  const { state, descriptors, emitter, navigateToTab, insets } = props;
  const { colors, scheme } = useTheme();
  const dark = scheme === 'dark';
  const reduceMotion = useReduceMotion();
  const reduceTransparency = useReduceTransparencySetting() ?? false;
  const kind = bubbleKind({ liquidGlass: isLiquidGlassAvailable() && isGlassEffectAPIAvailable(), reduceTransparency });

  // The tabs with a button (Your week has none and takes no room), and which of them is open (-1: a buttonless one).
  const routes = state.routes.filter((r) => StyleSheet.flatten(descriptors[r.key]?.options.tabBarItemStyle)?.display !== 'none');
  const currentIndex = routes.findIndex((r) => r.key === state.routes[state.index]?.key);

  // The bar's place on screen (gestures come in screen points) and its size.
  const wrap = useRef<ComponentRef<typeof View>>(null);
  const frame = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const measure = () => wrap.current?.measureInWindow((x, y, width, height) => (frame.current = { x, y, width, height }));
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
    measure();
  };
  // The stock bar pads its sides by the larger side inset and its bottom by the home indicator (the layout gives phones
  // without one a 4 pt top and 8 pt bottom instead).
  const side = Math.max(insets.left, insets.right);
  const strip: TabStrip = { left: side, itemWidth: routes.length ? (size.width - 2 * side) / routes.length : 0, count: routes.length };
  const contentTop = insets.bottom === 0 ? 4 : 0;
  const middleY = contentTop + ITEM_PAD + ITEM_MIDDLE;

  // The bubble: pose (where the finger is) and grow (0 = the small finger-down size, 1 = the full drag size).
  const anim = useRef({
    x: new Animated.Value(0),
    poseW: new Animated.Value(BUBBLE_PRESS.width),
    poseH: new Animated.Value(BUBBLE_PRESS.height),
    grow: new Animated.Value(0),
    opacity: new Animated.Value(0),
    zoom: new Animated.Value(1),
  }).current;
  const bubble = useMemo<Bubble>(() => {
    const k = strip.itemWidth / 78 || 1;
    const width = Animated.add(BUBBLE_PRESS.width * k, Animated.multiply(Animated.subtract(anim.poseW, BUBBLE_PRESS.width * k), anim.grow));
    const height = Animated.add(BUBBLE_PRESS.height, Animated.multiply(Animated.subtract(anim.poseH, BUBBLE_PRESS.height), anim.grow));
    const left = Animated.subtract(anim.x, Animated.divide(width, 2));
    const top = Animated.subtract(middleY, Animated.divide(height, 2));
    return { kind, left, top, width, height, opacity: anim.opacity };
  }, [anim, kind, strip.itemWidth, middleY]);

  // What the tabs show while dragging: the lens lights nothing outside itself; the highlight and pill light their tab.
  const [drag, setDrag] = useState<{ active: boolean; lit: number | null }>({ active: false, lit: null });
  // The lit tab last published ('none' before the drag's first move), so moving within a tab does not re-render the bar.
  const litRef = useRef<number | null | 'none'>('none');
  const view = useMemo<TabDragView>(() => {
    if (!drag.active) return RESTING;
    const litName = drag.lit === null ? null : routes[drag.lit]?.name;
    return { marks: false, lit: (name) => name === litName };
  }, [drag, routes]);

  const live = useRef({ strip, kind, reduceMotion, currentIndex, routes, emitter, navigateToTab });
  live.current = { strip, kind, reduceMotion, currentIndex, routes, emitter, navigateToTab };

  const place = (x: number) => {
    const { strip: s, kind: kd, reduceMotion: rm } = live.current;
    const pose = bubblePose(x, s, kd, rm);
    anim.x.setValue(pose.centreX);
    anim.poseW.setValue(pose.width);
    anim.poseH.setValue(pose.height);
    if (pose.litIndex !== litRef.current) {
      litRef.current = pose.litIndex;
      setDrag({ active: true, lit: pose.litIndex });
    }
  };
  // After a release that opens a tab, that tab stays lit (no mark) while the bubble shrinks, until the bar shows it
  // open: otherwise the old tab flashes lit for a frame (drawing frame 6). A refused tabPress clears it after a moment.
  const opening = useRef(false);
  const clearSoon = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!opening.current) return;
    opening.current = false;
    setDrag({ active: false, lit: null });
  }, [currentIndex]);
  useEffect(() => () => void (clearSoon.current && clearTimeout(clearSoon.current)), []);
  /** A new drag drops the last release's hold, so its timer cannot switch the new drag's lighting off. */
  const cancelOpening = () => {
    if (clearSoon.current) clearTimeout(clearSoon.current);
    clearSoon.current = null;
    opening.current = false;
  };
  const settle = (opened: number | null = null) => {
    if (clearSoon.current) clearTimeout(clearSoon.current);
    opening.current = opened !== null;
    setDrag(opened === null ? { active: false, lit: null } : { active: true, lit: opened });
    if (opened !== null)
      clearSoon.current = setTimeout(() => {
        opening.current = false;
        setDrag({ active: false, lit: null });
      }, 600);
    litRef.current = 'none';
    const rm = live.current.reduceMotion;
    Animated.parallel([
      Animated.timing(anim.opacity, { toValue: 0, duration: rm ? 150 : FADE_MS, easing: Easing.out(Easing.poly(2)), useNativeDriver: false }),
      ...(rm ? [] : [Animated.timing(anim.grow, { toValue: 0, duration: FADE_MS, easing: Easing.out(Easing.poly(2)), useNativeDriver: false })]),
      Animated.timing(anim.zoom, { toValue: rm ? 1 : LIFT_ZOOM, duration: FADE_MS, useNativeDriver: false }),
    ]).start();
  };
  const localX = (pageX: number) => pageX - frame.current.x;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => claimsTabDrag(g.dx, g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_e, g) => {
        cancelOpening();
        measure();
        const rm = live.current.reduceMotion;
        anim.opacity.stopAnimation();
        anim.grow.stopAnimation();
        place(localX(g.moveX));
        anim.zoom.setValue(rm ? 1 : LENS_ZOOM);
        if (rm) {
          anim.grow.setValue(1);
          anim.opacity.setValue(1);
        } else {
          // The bubble grows out of the tab under the finger.
          anim.grow.setValue(0);
          anim.opacity.setValue(1);
          Animated.spring(anim.grow, { toValue: 1, speed: 24, bounciness: 6, useNativeDriver: false }).start();
        }
      },
      onPanResponderMove: (_e, g) => place(localX(g.moveX)),
      onPanResponderRelease: (_e, g) => {
        const { strip: s, currentIndex: cur, routes: rs, emitter: em, navigateToTab: go } = live.current;
        const index = releaseTab(localX(g.moveX), g.moveY, s, frame.current.y, cur);
        const route = index === null ? undefined : rs[index];
        if (route) {
          // Exactly what a tap on that tab does (the stock bar's onPress).
          const event = em.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!event.defaultPrevented) go(route.key);
        }
        settle(route ? index : null);
      },
      onPanResponderTerminate: () => settle(),
    }),
  ).current;

  const accentIcon = dark ? colors.brand : colors.primary;

  return (
    <View ref={wrap} onLayout={onLayout} {...pan.panHandlers}>
      <BubbleContext.Provider value={bubble}>
        <TabDragContext.Provider value={view}>
          <BottomTabBar {...props} />
        </TabDragContext.Provider>
      </BubbleContext.Provider>
      {kind === 'glass' ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.lens, { left: bubble.left, top: bubble.top, width: bubble.width, height: bubble.height, opacity: anim.opacity }]}>
          <GlassView style={StyleSheet.absoluteFill} glassEffectStyle="regular" tintColor={TAB_LENS_TINT[dark ? 'dark' : 'light']} colorScheme={dark ? 'dark' : 'light'} />
          {/* What is under the lens, inked in the accent and magnified a little (the drawing's lens). */}
          <Animated.View
            style={[
              styles.copy,
              {
                width: size.width,
                left: Animated.subtract(Animated.divide(bubble.width, 2), Animated.multiply(anim.x, anim.zoom)),
                top: Animated.subtract(Animated.divide(bubble.height, 2), Animated.multiply(middleY, anim.zoom)),
                transform: [{ scale: anim.zoom }],
              },
            ]}
          >
            <TabDragContext.Provider value={ALL_LIT}>
              <View style={[styles.copyRow, { paddingTop: contentTop, paddingHorizontal: side }]}>
                {routes.map((route) => (
                  <LensTab key={route.key} options={descriptors[route.key].options} width={strip.itemWidth} color={String(accentIcon)} />
                ))}
              </View>
            </TabDragContext.Provider>
          </Animated.View>
        </Animated.View>
      ) : null}
      {kind === 'glass' ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.rim, TAB_LENS_RIM[dark ? 'dark' : 'light'], { left: bubble.left, top: bubble.top, width: bubble.width, height: bubble.height, opacity: anim.opacity }]}
        />
      ) : null}
    </View>
  );
}

const ALL_LIT: TabDragView = { marks: false, lit: () => true };

type TabOptions = BottomTabBarProps['descriptors'][string]['options'];

/** One tab as the lens shows it: the tab's own icon and label, lit, without the mark; its badge on top. */
function LensTab({ options, width, color }: { options: TabOptions; width: number; color: string }) {
  const title = options.title ?? '';
  const label = options.tabBarLabel;
  const badge = options.tabBarBadge;
  return (
    <View style={[styles.copyTab, { width }]}>
      <View style={styles.copyIcon}>{options.tabBarIcon?.({ focused: true, color, size: 24 })}</View>
      {typeof label === 'function' ? label({ focused: true, color, position: 'below-icon', children: title }) : <Text>{label ?? title}</Text>}
      {badge !== undefined ? (
        <View style={[styles.badge, { right: (width - 56) / 2 - 6 }]}>
          <Text style={[styles.badgeText, options.tabBarBadgeStyle]}>{badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The soft highlight (Android, older iPhones) and the solid Reduce Transparency pill: drawn behind the tabs, as the
 * tab bar's background (tabBarBackground in the tab layout). Nothing on iOS 26 with glass (the lens is on top).
 */
export function TabBubbleBackdrop(): ReactNode {
  const bubble = useContext(BubbleContext);
  const { colors } = useTheme();
  if (!bubble || bubble.kind === 'glass') return null;
  const solid = bubble.kind === 'solid';
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        solid ? styles.solid : styles.soft,
        { left: bubble.left, top: bubble.top, width: bubble.width, height: bubble.height, opacity: bubble.opacity, backgroundColor: colors.selectedTint },
        solid ? { borderColor: colors.selectedEdge } : null,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  lens: { position: 'absolute', borderRadius: 999, overflow: 'hidden' },
  rim: { position: 'absolute', borderRadius: 999, borderWidth: 1 },
  copy: { position: 'absolute', transformOrigin: '0 0' },
  copyRow: { flexDirection: 'row' },
  copyTab: { alignItems: 'center', padding: ITEM_PAD },
  copyIcon: { width: 56, height: 30, alignItems: 'center', justifyContent: 'flex-end' },
  badge: { position: 'absolute', top: 2 },
  badgeText: { minWidth: 17, height: 17, borderRadius: 9, overflow: 'hidden', fontSize: 11, lineHeight: 17, fontFamily: fontFamilyFor('sans', 700), textAlign: 'center', paddingHorizontal: 4 },
  soft: { position: 'absolute', borderRadius: 16 },
  solid: { position: 'absolute', borderRadius: 999, borderWidth: 1.5 },
});

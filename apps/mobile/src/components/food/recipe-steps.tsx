import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Keyboard, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { RecipeStep } from '@caltracker/shared';
import { useReduceMotion, useScreenReaderSetting } from '@/components/ui';
import { TickIcon } from '@/components/ui/icons';
import type { ScreenScroll } from '@/components/ui/screen';
import { androidFitProps } from '@/lib/android-layout';
import { claimsSwipe } from '@/lib/logger-v2-swipe';
import { RECIPE_STEPS, dragShift, mainButtonTitle, moveMs, nextStep, previousStep, releasedStep, stepLabel, stepShift, stepSpoken } from '@/lib/recipe-steps';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

const EASE = Easing.out((t) => Easing.cubic(t));

/** 1 Details, 2 Ingredients, 3 Instructions: the step shown is filled, the ones before it have a tick. A tap goes there. */
export function RecipeStepper({ step, onStep }: { step: RecipeStep; onStep: (step: RecipeStep) => void }) {
  const { fontScale } = useWindowDimensions();
  const { colors } = useTheme();
  return (
    <View style={styles.stepper}>
      <View pointerEvents="none" style={[styles.line, { backgroundColor: colors.divider }]} />
      {RECIPE_STEPS.map(({ step: n, label }) => {
        const on = n === step;
        const done = n < step;
        return (
          <Pressable
            key={n}
            onPress={() => onStep(n)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={stepSpoken(n, step)}
            testID={`recipe-step-${n}`}
            style={({ pressed }) => [styles.step, pressed && { opacity: pressedOpacity }]}
          >
            <View style={[styles.circle, on && styles.circleOn, done && styles.circleDone]}>
              {done ? <TickIcon size={16} color={palette.primary} /> : <Text style={[font(800, 14), { color: on ? palette.onPrimary : palette.text2 }]} maxFontSizeMultiplier={1.3}>{n}</Text>}
            </View>
            <Text style={[font(on ? 800 : 700, 13), !on && { color: palette.text2 }]} maxFontSizeMultiplier={1.3} numberOfLines={1} {...androidFitProps(Platform.OS, fontScale)}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pinned under every step: Back (from step 2) and Next, or Save recipe on the last. */
export function RecipeStepButtons({ step, busy, canSave, onStep, onSave }: { step: RecipeStep; busy: boolean; canSave: boolean; onStep: (step: RecipeStep) => void; onSave: () => void }) {
  const { lift } = useTheme();
  const back = previousStep(step);
  const next = nextStep(step);
  const saves = next === null;
  const off = busy || (saves && !canSave);
  return (
    <View style={styles.buttons}>
      {back ? (
        <Pressable onPress={() => onStep(back)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Back to ${stepLabel(back)}`} testID="recipe-step-back" style={({ pressed }) => [styles.button, styles.back, lift('button'), (pressed || busy) && { opacity: pressedOpacity }]}>
          <Text style={font(800, 17)} maxFontSizeMultiplier={1.4}>Back</Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={next ? () => onStep(next) : onSave}
        disabled={off}
        accessibilityRole="button"
        accessibilityState={{ disabled: off, busy }}
        testID={saves ? 'recipe-save' : 'recipe-step-next'}
        style={({ pressed }) => [styles.button, styles.main, (pressed || off) && { opacity: pressedOpacity }]}
      >
        <Text style={[font(800, 17), styles.mainText]} maxFontSizeMultiplier={1.4}>
          {mainButtonTitle(step, busy)}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Moves between the steps. `step` is the one the bar and the buttons show, at once; `settled` is the page that takes
 * the room on screen, changed when the pages have finished sliding. A swipe follows the finger as in the workout logger:
 * it starts only on a clearly sideways move, never from a held handle or a text box being typed in, and is off with
 * VoiceOver (the bar, Next and Back stay). With Reduce Motion the page changes without sliding.
 */
export function useRecipePager(scroll: RefObject<ScreenScroll | null>) {
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReaderSetting() ?? false;
  const [step, setStep] = useState<RecipeStep>(1);
  const [settled, setSettled] = useState<RecipeStep>(1);
  const [moving, setMoving] = useState(false);
  const [top, setTop] = useState(0);
  const [shift] = useState(() => new Animated.Value(0));
  /** A drag handle or a text box being typed in has the finger: no swipe. */
  const held = useRef(false);
  const at = useRef({ step, x: 0, dragging: false });

  const settle = useCallback((to: RecipeStep) => {
    setSettled(to);
    setMoving(false);
  }, []);

  const show = useCallback(() => {
    setTop(scroll.current?.offset() ?? 0);
    setMoving(true);
  }, [scroll]);

  const slide = useCallback(
    (to: RecipeStep) => {
      const target = stepShift(to, width);
      const from = at.current.x;
      at.current.x = target;
      if (reduceMotion) {
        shift.setValue(target);
        settle(to);
        return;
      }
      Animated.timing(shift, { toValue: target, duration: moveMs(from, target, width), easing: EASE, useNativeDriver: true }).start(({ finished }) => {
        if (finished && at.current.step === to) settle(to);
      });
    },
    [reduceMotion, settle, shift, width],
  );

  const goTo = useCallback(
    (to: RecipeStep) => {
      const from = at.current.step;
      if (to !== from) {
        Keyboard.dismiss();
        at.current.step = to;
        setStep(to);
        AccessibilityInfo.announceForAccessibility(stepSpoken(to, to));
        if (!at.current.dragging && !reduceMotion) show();
      }
      at.current.dragging = false;
      slide(to);
    },
    [reduceMotion, show, slide],
  );

  // A new page starts at its top; turning an iPad keeps the step in place.
  useLayoutEffect(() => scroll.current?.toTop(), [scroll, settled]);
  useEffect(() => {
    shift.stopAnimation();
    at.current.x = stepShift(at.current.step, width);
    shift.setValue(at.current.x);
    settle(at.current.step);
  }, [settle, shift, width]);

  const live = useRef({ goTo, show, settle, width, off: screenReader, still: reduceMotion });
  live.current = { goTo, show, settle, width, off: screenReader, still: reduceMotion };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => !live.current.off && !(at.current.step === 1 && g.dx > 0) && claimsSwipe(g.dx, g.dy, held.current), // to the right on step 1 is the phone's own swipe back
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          at.current.dragging = true;
          if (live.current.still) return;
          // A swipe during a move: that move is finished first, so the drag starts from a whole page.
          shift.stopAnimation();
          at.current.x = stepShift(at.current.step, live.current.width);
          shift.setValue(at.current.x);
          live.current.settle(at.current.step);
          live.current.show();
        },
        onPanResponderMove: (_e, g) => {
          if (live.current.still) return;
          at.current.x = dragShift(at.current.step, live.current.width, g.dx);
          shift.setValue(at.current.x);
        },
        onPanResponderRelease: (_e, g) => live.current.goTo(releasedStep(at.current.step, g.dx, g.dy, g.vx)),
        onPanResponderTerminate: () => live.current.goTo(at.current.step),
      }),
    [shift],
  );

  return { step, settled, moving, top, shift, width, held, goTo, handlers: pan.panHandlers };
}

export type RecipePager = ReturnType<typeof useRecipePager>;

/**
 * The three pages. All stay mounted, so what was typed is kept on every step. The settled one takes the room; the
 * others are drawn beside it only while something moves, level with the top of the screen, and are hidden otherwise.
 */
export function RecipePages({ pager, pages }: { pager: RecipePager; pages: readonly [ReactNode, ReactNode, ReactNode] }) {
  const { shift, width, settled, moving, top } = pager;
  const places = useMemo(() => RECIPE_STEPS.map((s) => Animated.add(shift, (s.step - 1) * width)), [shift, width]);
  return (
    <View>
      {RECIPE_STEPS.map(({ step: n }, i) => {
        const here = n === settled;
        return (
          <Animated.View
            key={n}
            testID={`recipe-page-${n}`}
            pointerEvents={here ? 'auto' : 'none'}
            accessibilityElementsHidden={!here}
            importantForAccessibility={here ? 'auto' : 'no-hide-descendants'}
            style={[styles.page, !here && (moving ? [styles.beside, { top }] : styles.hidden), { transform: [{ translateX: places[i] }] }]}
          >
            {pages[i]}
          </Animated.View>
        );
      })}
    </View>
  );
}

/** The editor's title, as drawn (serif 22). */
export function RecipeEditorTitle() {
  return (
    <Text style={[foodText.title, styles.title]} accessibilityRole="header" maxFontSizeMultiplier={1.4} numberOfLines={1}>
      Recipe Editor
    </Text>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14 },
  line: { position: 'absolute', left: 60, right: 60, top: 15, height: 2 },
  step: { width: 92, minHeight: 44, alignItems: 'center', gap: 5 },
  circle: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  circleOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  circleDone: { backgroundColor: palette.card, borderColor: palette.primary },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  back: { width: 104, backgroundColor: palette.card, borderWidth: 1.5, borderColor: palette.line },
  main: { flex: 1, backgroundColor: palette.primary },
  mainText: { color: palette.onPrimary },
  page: { gap: 12 },
  beside: { position: 'absolute', left: 0, right: 0 },
  hidden: { display: 'none' },
  title: { flex: 1, textAlign: 'center', fontSize: 22, lineHeight: 28 },
});

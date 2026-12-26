import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useReduceMotion } from '@/components/ui/button';
import { TickIcon } from '@/components/ui/icons';
import { searchStepsStyle } from '@/components/ui/painter-food';
import { SEARCH_STEPS, SEARCH_STEPS_LABEL, stepIconSize } from '@/lib/food-search-flow';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';

const LINE = 20;

/** The turning ring of the step that is still running. Still when Reduce Motion is on. */
function Ring({ size, color }: { size: number; color: string }) {
  const reduce = useReduceMotion();
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 900, easing: (t) => t, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, turn]);
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round">
        <Circle cx={12} cy={12} r={9} opacity={0.25} />
        <Path d="M12 3a9 9 0 0 1 9 9" />
      </Svg>
    </Animated.View>
  );
}

/**
 * Food search steps (drawing 2026-12-24-search-steps): shown under the foods already found while USDA is the one search
 * still out (see `searchStepsShown`). Every tick is a search that really finished. One element for a screen reader.
 * `noLineAbove` is read by FoodGroup: the block sits right under the last food, with no separator.
 */
export function SearchSteps({ testID }: { testID?: string; noLineAbove?: boolean }) {
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const s = searchStepsStyle(scheme);
  const icon = stepIconSize(fontScale);
  // Icons sit on the first line of their words when the words wrap (largest text).
  const top = Math.max(0, (LINE * Math.max(fontScale, 1) - icon) / 2);
  return (
    <View style={s.box} testID={testID} accessible accessibilityRole="progressbar" accessibilityLabel={SEARCH_STEPS_LABEL} accessibilityLiveRegion="polite">
      {SEARCH_STEPS.map((step) => (
        <View key={step.label} style={styles.row}>
          <View style={{ marginTop: top }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {step.done ? <TickIcon size={icon} color={s.done} /> : <Ring size={icon} color={s.now} />}
          </View>
          <Text style={[font(step.done ? 500 : 700, 14), styles.text, { color: step.done ? s.doneText : s.nowText }]}>{step.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  text: { flex: 1, lineHeight: LINE },
});

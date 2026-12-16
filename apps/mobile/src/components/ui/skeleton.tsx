import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue } from 'react-native';
import { useTheme } from '@/theme/use-theme';
import { useReduceMotion } from './button';
import { Chip } from './kit-parts';
import { skeletonStyle } from './painter-style';

/** A loading placeholder block: the `loading` fill, a slow pulse (still when Reduce Motion is on), hidden from VoiceOver. */
export function Skeleton({ width = '100%', height = 16, radius, testID }: { width?: DimensionValue; height?: number; radius?: number; testID?: string }) {
  const { scheme } = useTheme();
  const reduce = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 0.55, duration: 800, useNativeDriver: true }), Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [reduce, pulse]);
  return <Animated.View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[skeletonStyle(scheme, width, height, radius), { opacity: reduce ? 1 : pulse }]} />;
}

/** "Updating..." while a screen shows its saved copy and the fresh read is on the way (improvements 17). */
export function UpdatingChip({ label = 'Updating…', testID = 'updating-chip' }: { label?: string; testID?: string }) {
  return <Chip testID={testID} label={label} accessibilityLabel={label} />;
}

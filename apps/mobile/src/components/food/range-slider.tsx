import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { dragValue, moveThumb, nudgeThumb, thumbText, valueToFraction, type SliderScale, type Thumb } from '@/lib/range-slider';
import { palette, tileOnEdge } from '@/theme/theme';

const THUMB = tapTarget.min; // 44 pt hit area; the dot drawn inside is 24 pt
const DOT = 24;

type Props = {
  label: string;
  scale: SliderScale & { unit: string };
  lo: number;
  hi: number;
  /** Called with the new (lo, hi), both snapped, lo <= hi. */
  onChange: (lo: number, hi: number) => void;
  testID: string;
};

/**
 * Two-thumb range slider (PanResponder, no native dependency). Each thumb is a 44 pt target that drags along the track
 * and snaps to the scale's step; for VoiceOver / TalkBack it is an adjustable element with increment and decrement.
 * The thumbs keep 44 pt of room at both ends, so the track is the width minus one thumb.
 */
export function RangeSlider({ label, scale, lo, hi, onChange, testID }: Props) {
  const [width, setWidth] = useState(0);
  const track = Math.max(width - THUMB, 0);
  const latest = useRef({ lo, hi, track, scale, onChange });
  latest.current = { lo, hi, track, scale, onChange };
  const start = useRef(0);

  const responders = useMemo(() => {
    const make = (which: Thumb) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.current = which === 'min' ? latest.current.lo : latest.current.hi;
        },
        onPanResponderMove: (_e, g) => {
          const c = latest.current;
          const [nlo, nhi] = moveThumb(which, dragValue(start.current, g.dx, c.track, c.scale), c.lo, c.hi, c.scale);
          if (nlo !== c.lo || nhi !== c.hi) c.onChange(nlo, nhi);
        },
      });
    return { min: make('min'), max: make('max') };
  }, []);

  const frac = (v: number) => valueToFraction(v, scale);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const act = (which: Thumb, dir: 1 | -1) => {
    const [nlo, nhi] = nudgeThumb(which, dir, lo, hi, scale);
    if (nlo !== lo || nhi !== hi) onChange(nlo, nhi);
  };

  return (
    <View style={styles.wrap} onLayout={onLayout} testID={testID}>
      <View style={[styles.rail, { left: THUMB / 2, right: THUMB / 2 }]} />
      <View style={[styles.fill, { left: THUMB / 2 + frac(lo) * track, width: (frac(hi) - frac(lo)) * track }]} />
      {(['min', 'max'] as const).map((which) => {
        const v = which === 'min' ? lo : hi;
        return (
          <View
            key={which}
            {...responders[which].panHandlers}
            style={[styles.thumb, { left: frac(v) * track }]}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`${label} ${which}`}
            accessibilityValue={{ text: thumbText(which, v, scale) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => act(which, e.nativeEvent.actionName === 'increment' ? 1 : -1)}
            testID={`${testID}-${which}`}
          >
            <View style={styles.dot} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: THUMB, justifyContent: 'center' },
  rail: { position: 'absolute', height: 4, borderRadius: 2, backgroundColor: palette.surface },
  fill: { position: 'absolute', height: 4, backgroundColor: palette.primary },
  thumb: { position: 'absolute', top: 0, width: THUMB, height: THUMB, alignItems: 'center', justifyContent: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: palette.card, borderWidth: 2.5, borderColor: tileOnEdge },
});

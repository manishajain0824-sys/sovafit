import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { glowFor } from './kit-style';
import { useKit } from './use-kit';

/**
 * The page's ONE soft copper glow, top-right. Put it first inside the screen's root view (behind the content); it takes no
 * touches and is hidden from screen readers. One per screen, never inside a card.
 */
export function GlowBackdrop({ size = 420 }: { size?: number }) {
  const { scheme } = useKit();
  const g = glowFor(scheme);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="kitGlow" cx="0.75" cy="0.25" r="0.75">
            <Stop offset="0" stopColor={g.color} stopOpacity={g.opacity} />
            <Stop offset="1" stopColor={g.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={size} height={size} fill="url(#kitGlow)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { position: 'absolute', top: 0, right: 0 } });

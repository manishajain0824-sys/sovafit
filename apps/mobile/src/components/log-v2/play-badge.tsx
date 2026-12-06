// Logger v2: the small play badge on an exercise picture (the approved mock-up): the picture opens How to (video and
// steps). Decorative; the picture's own button says what it does.
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { palette } from '@/theme/theme';

export function PlayBadge({ size = 22 }: { size?: number }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}>
      <Svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24">
        <Path d="M8 5v14l11-7z" fill={palette.text} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', right: 4, bottom: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.card, opacity: 0.92 },
});

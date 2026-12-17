import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Feedback } from '@caltracker/shared';
import { tileFill } from '@/theme/theme';
import { onGradientTileFill } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { AccentEdge } from '@/components/ui/accent-edge';
import { font } from './food-type';

// N3 PR5 (mockup nutrition-n3 v63, frame 6): the praise / reassurance / hint card on the Food tab. An accent card:
// palette accent only (Dark copper / Light Deep Slate), 6 px left bar, a soft left gradient, an icon tile. Never green or
// yellow, never red; kcal stays kcal. Praise gets a check, everything else an info mark.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
/** `#RRGGBB` plus an alpha byte; anything else falls back to no tint. */
const tint = (hex: string, alpha: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : 'transparent');

function Mark({ praise, color }: { praise: boolean; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Circle cx={12} cy={12} r={9} />
      <Path d={praise ? 'M8 12.5l2.8 2.8L16 9.5' : 'M12 11v5.5M12 7.8v.1'} />
    </Svg>
  );
}

export function FeedbackCard({ feedback, testID }: { feedback: Feedback; testID: string }) {
  const { colors, lift, scheme } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${feedback.title}. ${feedback.body}`}
      testID={testID}
      style={[
        styles.card,
        { backgroundColor: tileFill, backgroundImage: `linear-gradient(90deg, ${tint(colors.accentText, '1F')} 0%, ${tint(colors.accentText, '00')} 45%)` },
        lift('card'),
      ]}
    >
      <AccentEdge radius={20} width={6} tint={colors.accentText} />
      <View style={[styles.iconTile, { backgroundColor: onGradientTileFill(scheme) }]}>
        <Mark praise={feedback.kind === 'praise'} color={colors.accentText} />
      </View>
      <View style={styles.flex}>
        <Text style={[font(800, 16), { color: colors.text }]} maxFontSizeMultiplier={1.4}>
          {feedback.title}
        </Text>
        <Text style={[font(700, 14), { color: colors.text2 }]} maxFontSizeMultiplier={1.4}>
          {feedback.body}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 20, padding: 14, paddingLeft: 20, overflow: 'hidden' },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});

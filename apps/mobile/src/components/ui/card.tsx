import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { elevatedFill, featureFill, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import Svg, { Path } from 'react-native-svg';
import { accentLine, cardOverlay, painterCardStyle, tileBottomLine, type PainterCardVariant } from './painter-style';

/**
 * How a card sits on the page. Today all three are the card colour with no border and no shadow (UI rules §2.8). With
 * the light-theme refresh (useTheme().refresh) they lift: a 1 px border and a soft, low shadow; `elevated` is white
 * with a slightly deeper shadow (the screen's key card), `feature` is the screen's one charcoal hero card (put
 * onFeature / onFeature2 / orangeOnFeature on it).
 */
export type CardVariant = 'card' | 'elevated' | 'feature';

/**
 * Painter kit (rules 26, 27): `l1` card (edge hairline, shadow.md), `hero` (accent border, corner glow, shadow.lg; one per screen),
 * `row`, `tile` (small card with a wash) and `nested` (nest fill, radius = parent minus 6). Coloured only from design tokens.
 */
export type { PainterCardVariant };
const PAINTER = new Set<string>(['l1', 'hero', 'row', 'tile', 'nested']);

const FILL = { card: palette.card, elevated: elevatedFill, feature: featureFill } as const;

export function Card({
  children,
  style,
  testID,
  variant = 'card',
  parentRadius,
  accent = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  variant?: CardVariant | PainterCardVariant;
  /** `nested` only: the parent card's radius (default 20). */
  parentRadius?: number;
  /** `l1` only: add the curved left accent line (`row` always has it, `tile` has the curved bottom line). */
  accent?: boolean;
}) {
  const { radius, space, device, lift, scheme } = useTheme();
  if (PAINTER.has(variant)) {
    const v = variant as PainterCardVariant;
    const overlay = cardOverlay(v, scheme);
    const line = accentLine(v, scheme, accent);
    const tile = v === 'tile' ? tileBottomLine(scheme) : null;
    return (
      <View testID={testID} style={[painterCardStyle(v, scheme, parentRadius), style]}>
        {overlay ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, overlay]} testID={testID ? `${testID}-overlay` : undefined} /> : null}
        {line ? (
          <View pointerEvents="none" style={line.clip} testID={testID ? `${testID}-accent` : undefined}>
            <View pointerEvents="none" style={line.line} />
          </View>
        ) : null}
        {tile ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} testID={testID ? `${testID}-accent` : undefined}>
            <Svg style={tile.left} width={tile.r} height={tile.r}>
              <Path d={tile.leftPath} fill={tile.color} />
            </Svg>
            <View style={tile.strip} />
            <Svg style={tile.right} width={tile.r} height={tile.r}>
              <Path d={tile.rightPath} fill={tile.color} />
            </Svg>
          </View>
        ) : null}
        {children}
      </View>
    );
  }
  const legacy = variant as CardVariant;
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: FILL[legacy], borderRadius: radius.card, padding: device === 'tablet' ? space[6] : space[4], gap: space[4] }, lift(legacy), style]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card },
});

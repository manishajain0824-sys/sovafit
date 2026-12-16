import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { cardStyle, type CardEdge, type CardVariant } from './kit-style';
import { useKit } from './use-kit';

/**
 * The shared card: `card` (standard), `feature` (the screen's one charcoal hero card) or `inset` (a tile inside a card),
 * with a 1 px edge and the soft shadow. `edge="selected"` is the copper 1.5 px edge + tint. Padding 16 phone / 24 iPad.
 * With `onPress` it is one button (44 pt+ by its padding); give it an accessibilityLabel.
 */
export function Card({
  children,
  variant = 'card',
  edge,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: {
  children: ReactNode;
  variant?: CardVariant;
  edge?: CardEdge;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { scheme, space, pad } = useKit();
  const base: StyleProp<ViewStyle> = [cardStyle(scheme, variant, edge), { padding: variant === 'inset' ? space[3] : pad, gap: space[3] }, style];
  if (!onPress) return <View testID={testID} style={base}>{children}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  );
}

import { View, type ColorValue } from 'react-native';
import { accentSmall, radius } from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';
import { leftEdgeLine } from './painter-style';

/**
 * The kit's curved left accent line for a hand-built rounded card (food, progress): first child of a card with `overflow: 'hidden'`.
 * `radius` is the card's corner radius, `width` and `color` keep the line's thickness and colour. Never draw a flat bar or a
 * borderLeft on a rounded card (a source test enforces it).
 */
export function AccentEdge({ radius, width, tint, testID }: { radius: number; width: number; tint: ColorValue; testID?: string }) {
  const { clip, line } = leftEdgeLine(radius, width, tint);
  return (
    <View pointerEvents="none" style={clip} testID={testID}>
      <View pointerEvents="none" style={line} />
    </View>
  );
}

/** The same line in the kit's accent colour and width (hero cards, dialogs): first child of a card with `overflow: 'hidden'`. */
export function KitAccentEdge({ testID }: { testID?: string }) {
  const { scheme } = useTheme();
  return <AccentEdge radius={radius.card - 1} width={accentSmall[scheme].lineWidth} tint={accentSmall[scheme].line} {...(testID ? { testID } : null)} />;
}

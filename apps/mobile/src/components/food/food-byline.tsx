import { Text } from 'react-native';
import { palette } from '@/theme/theme';
import { font, foodText } from './food-type';

/**
 * The line under a food's name: its brand, then "✓ Saved to Saved > Foods" for a scan. `saved` null is a save still on its way: the
 * words keep their place unseen, so the page does not move when they appear. false: not shown.
 */
export function FoodByline({ brand, saved }: { brand: string | null; saved: boolean | null }) {
  if (!brand && saved === false) return null;
  const unseen = saved === null && { color: 'transparent' };
  return (
    <Text
      style={[font(500, 15), foodText.muted]}
      accessibilityLabel={saved === null && brand ? brand : undefined}
      accessibilityElementsHidden={saved === null && !brand}
      importantForAccessibility={saved === null && !brand ? 'no-hide-descendants' : 'auto'}
      testID={saved ? 'food-scanned-saved' : undefined}
    >
      {brand}
      {brand && saved !== false ? <Text style={unseen}>{'  ·  '}</Text> : null}
      {saved !== false ? <Text style={[font(700, 13), { color: palette.copperText }, unseen]}>{'✓ Saved to Saved > Foods'}</Text> : null}
    </Text>
  );
}

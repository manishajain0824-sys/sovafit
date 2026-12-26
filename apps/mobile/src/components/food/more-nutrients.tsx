import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { LABEL_KEYS, LABEL_NAMES, hasNutrients, nutrientText, partialNote, type NutrientSum } from '@caltracker/shared';
import { Skeleton } from '@/components/ui/skeleton';
import { palette, pressedOpacity } from '@/theme/theme';
import { font, foodText } from './food-type';
import { ThinChevron } from './tab-icons';

type Props = {
  sum: NutrientSum;
  /** What was added up: the day's meals, or one meal's foods (the words of the last line). */
  of: 'meals' | 'foods';
  testID: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * "More nutrients" (MJ, 24 Dec, drawing v1): one folded line under the day's numbers and under an open meal's foods; a tap
 * shows the five label numbers. "—" = nobody knows it, "0 g" = a known 0. Nothing known at all = no line.
 */
export function MoreNutrients(props: Props) {
  const [open, setOpen] = useState(false);
  return <NutrientRows {...props} open={open} onToggle={() => setOpen((o) => !o)} />;
}

/** While the day is read: a grey shape where the line will be, as tall as the line, so what sits under it does not drop when the numbers arrive. */
export function MoreNutrientsShape({ style, color, testID }: { style?: StyleProp<ViewStyle>; color?: ColorValue | undefined; testID: string }) {
  return (
    <View style={style} testID={testID}>
      <View style={styles.head}>
        <Skeleton color={color} width="38%" height={12} radius={6} />
      </View>
    </View>
  );
}

export function NutrientRows({ sum, of, testID, style, open, onToggle }: Props & { open: boolean; onToggle: () => void }) {
  if (!hasNutrients(sum)) return null;
  const note = partialNote(sum, of);
  return (
    <View style={style} testID={testID}>
      <Pressable
        onPress={onToggle}
        hitSlop={{ top: 6, bottom: 6 }}
        accessibilityRole="button"
        accessibilityLabel="More nutrients"
        accessibilityState={{ expanded: open }}
        testID={`${testID}-toggle`}
        style={({ pressed }) => [styles.head, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={font(700, 13)} maxFontSizeMultiplier={1.3}>
          More nutrients
        </Text>
        <View style={open ? styles.chevronOpen : undefined} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ThinChevron size={14} color={palette.text2} />
        </View>
      </Pressable>
      {open
        ? LABEL_KEYS.map((k) => {
            const value = nutrientText(k, sum.values[k]);
            const unknown = sum.values[k] === null;
            return (
              <View key={k} style={styles.row} accessible accessibilityLabel={`${LABEL_NAMES[k]}, ${unknown ? 'not known' : value}`} testID={`${testID}-${k}`}>
                <Text style={[font(500, 13), foodText.muted, styles.name]} maxFontSizeMultiplier={1.3}>
                  {LABEL_NAMES[k]}
                </Text>
                <Text style={[font(700, 13), unknown && foodText.muted]} maxFontSizeMultiplier={1.3}>
                  {value}
                </Text>
              </View>
            );
          })
        : null}
      {open && note ? (
        <Text style={[font(500, 12), foodText.muted, styles.note]} maxFontSizeMultiplier={1.3} testID={`${testID}-note`}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  row: { minHeight: 25, flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1 },
  note: { paddingTop: 5, paddingBottom: 4 },
});

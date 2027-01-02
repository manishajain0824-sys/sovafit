import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LABEL_KEYS, LABEL_NAMES, LABEL_UNITS, type LabelKey } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { inputFill, palette, pressedOpacity } from '@/theme/theme';

const Chevron = ({ up }: { up: boolean }) => (
  <Svg width={16} height={16} viewBox="0 0 16 16" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Path d={up ? 'M3 10.5 8 5.5l5 5' : 'M3 5.5l5 5 5-5'} fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/**
 * Type calories, under the four numbers: "More from the label (optional)", folded away by default (picture v2, 21 Dec).
 * Blank boxes (no "0"), the same box and unit look as Calories. Never hides a number that was typed.
 */
export function ManualLabelFields({ text, onChange, open, onToggle, natural, heading }: {
  text: Record<LabelKey, string>;
  onChange: (key: LabelKey, value: string) => void;
  open: boolean;
  onToggle: () => void;
  /** Total minus added sugars; shown under the boxes when both are typed. */
  natural: number | null;
  /** The one Create form's row: "Sugar, fiber, sodium" in bold, "optional" soft (picture v9). */
  heading?: { strong: string; soft: string };
}) {
  const used = LABEL_KEYS.some((k) => text[k].trim() !== '');
  const shown = open || used;
  return (
    <View style={styles.wrap} testID="add-manual-more">
      <Pressable
        onPress={onToggle}
        disabled={used}
        accessibilityRole="button"
        accessibilityLabel={heading ? `${heading.strong}, ${heading.soft}` : 'More from the label (optional)'}
        accessibilityState={{ expanded: shown, disabled: used }}
        testID="add-manual-more-toggle"
        style={({ pressed }) => [styles.head, heading && styles.headTopOnly, pressed && { opacity: pressedOpacity }]}
      >
        {heading ? (
          <Text style={[font(800, 14), styles.flex]}>
            {heading.strong}
            <Text style={[font(500, 13), foodText.muted]}>{`  ${heading.soft}`}</Text>
          </Text>
        ) : (
          <Text style={foodText.overline}>More from the label (optional)</Text>
        )}
        <Chevron up={shown} />
      </Pressable>
      {shown ? (
        <View style={styles.grid}>
          {LABEL_KEYS.map((k) => (
            <View key={k} style={styles.cell}>
              <Text style={[font(500, 13), foodText.muted]}>{LABEL_NAMES[k]}</Text>
              <View style={[styles.input, styles.unitBox]}>
                <FoodInput
                  testID={`add-manual-${k}`}
                  accessibilityLabel={`${LABEL_NAMES[k]} in ${LABEL_UNITS[k] === 'mg' ? 'milligrams' : 'grams'}`}
                  value={text[k]}
                  onChangeText={(v) => onChange(k, v)}
                  {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
                  inputAccessoryViewID="add-manual-no-accessory"
                  returnKeyType="done"
                  wrapStyle={styles.flex}
                  style={[font(800, 18), styles.number]}
                />
                <Text style={[font(700, 14), foodText.muted]}>{LABEL_UNITS[k]}</Text>
              </View>
            </View>
          ))}
          {/* An odd number of boxes: an empty cell keeps the last one half wide, as drawn. */}
          {LABEL_KEYS.length % 2 === 1 ? <View style={styles.cell} testID="add-manual-more-spacer" /> : null}
        </View>
      ) : null}
      {shown && natural !== null ? (
        <Text style={[font(500, 14), foodText.muted]} testID="add-manual-natural-sugar">
          Natural sugar: {natural} g
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  head: { minHeight: 48, borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.divider, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // The Create form draws one line above the row only (picture v9).
  headTopOnly: { borderBottomWidth: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '47%', flexGrow: 1, gap: 6 },
  flex: { flex: 1 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 44, fontVariant: ['lining-nums', 'tabular-nums'] },
});

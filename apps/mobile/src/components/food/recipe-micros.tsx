import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { microText, type recipeMicroRows } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { isLargeText, numberFit } from '@/lib/large-text';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';

export type RecipeMicroRow = ReturnType<typeof recipeMicroRows>[number];

/**
 * Micronutrients under the macros on a recipe's nutrition card (Luis, 1 Jan 2027, drawing-v2): closed by default, then
 * two columns per serving (one at the largest text). A number nobody has is a dash.
 */
export function RecipeMicros({ rows }: { rows: readonly RecipeMicroRow[] }) {
  const [open, setOpen] = useState(false);
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
  return (
    <View style={styles.wrap}>
      <View style={styles.line} />
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID="recipe-micros-toggle"
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
      >
        <Text style={[font(800, 13.5), styles.text, styles.title]} {...numberFit(large)}>Micronutrients</Text>
        <ChevronIcon size={18} direction={open ? 'up' : 'down'} color={palette.accentText} />
      </Pressable>
      {open ? (
        <View style={styles.list} testID="recipe-micros">
          {rows.map((r) => (
            <View
              key={r.key}
              testID={`recipe-micro-${r.key}`}
              style={[styles.row, large && styles.wide]}
              accessible
              accessibilityLabel={`${r.label} ${r.known ? microText(r.value, r.unit) : 'no number'}`}
            >
              <View style={[styles.line, styles.edge]} />
              <Text style={[font(500, 12.5), styles.label]}>{r.label}</Text>
              <Text style={[font(800, 12.5), styles.value]}>{r.known ? microText(r.value, r.unit) : '–'}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12 },
  line: { height: 1, backgroundColor: palette.line },
  // Along the top of a row.
  edge: { position: 'absolute', top: 0, left: 0, right: 0 },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: tapTarget.min },
  pressed: { opacity: pressedOpacity },
  title: { flex: 1 },
  text: { color: palette.text },
  list: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  // Just under half, so the last of an odd number stays in its own column.
  row: { width: '47%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 6, minHeight: 30, paddingVertical: 4 },
  wide: { width: '100%' },
  label: { color: palette.text2 },
  value: { color: palette.text, fontVariant: ['lining-nums', 'tabular-nums'] },
});

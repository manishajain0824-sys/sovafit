import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { ChevronIcon } from '@/components/ui/icons';
import { FOOD_SORTS, type FoodSort } from '@/lib/log-meal-logic';
import { palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { font } from './food-type';

/** Saved > Foods: "Sort ⌄" at the right of the tag chips, and its menu under it (approved drawing, 24 Dec). */
export function FoodSortButton({ value, onChange }: { value: FoodSort; onChange: (sort: FoodSort) => void }) {
  const button = useRef<ComponentRef<typeof View>>(null);
  const window = useWindowDimensions();
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const close = () => setAt(null);
  const label = FOOD_SORTS.find((s) => s.key === value)?.label ?? '';
  return (
    <View ref={button} collapsable={false} style={styles.anchor}>
      <Pressable
        onPress={() => button.current?.measureInWindow((x, y, w, h) => setAt({ top: y + h + 4, right: Math.max(12, window.width - x - w) }))}
        accessibilityRole="button"
        accessibilityLabel={`Sort, ${label}`}
        accessibilityState={{ expanded: at !== null }}
        testID="add-foods-sort"
        style={({ pressed }) => [styles.button, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={font(700, 14)} maxFontSizeMultiplier={1.3}>
          Sort
        </Text>
        <ChevronIcon size={14} direction="down" />
      </Pressable>
      <Modal visible={at !== null} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close" testID="add-foods-sort-backdrop" />
          <View style={[styles.menu, at]} accessibilityViewIsModal onAccessibilityEscape={close} testID="add-foods-sort-menu">
            {FOOD_SORTS.map((s) => {
              const on = s.key === value;
              return (
                <Pressable
                  key={s.key}
                  onPress={() => {
                    onChange(s.key);
                    close();
                  }}
                  accessibilityRole="menuitem"
                  accessibilityLabel={s.label}
                  accessibilityState={{ selected: on }}
                  testID={`add-foods-sort-${s.key}`}
                  style={({ pressed }) => [styles.item, on && styles.itemOn, pressed && { opacity: pressedOpacity }]}
                >
                  <Text style={[font(on ? 800 : 500, 14), styles.itemText]} maxFontSizeMultiplier={1.3}>
                    {s.label}
                  </Text>
                  {on ? <Text style={font(800, 14)}>✓</Text> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { marginLeft: 'auto' },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 8 },
  backdrop: { flex: 1, backgroundColor: palette.scrim },
  menu: { position: 'absolute', width: 200, padding: 4, borderRadius: 14, borderWidth: 1, borderColor: palette.line, backgroundColor: sheetFill },
  item: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, borderRadius: 10 },
  itemOn: { backgroundColor: palette.surface },
  itemText: { flexShrink: 1 },
});

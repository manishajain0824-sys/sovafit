import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { foodChipStyle } from '@/components/ui/painter-food';
import { ChevronIcon } from '@/components/ui/icons';
import { FOOD_SORTS, type FoodSort } from '@/lib/log-meal-logic';
import { palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';

type ViewRef = RefObject<ComponentRef<typeof View> | null>;
/** Where the menu opens: its top and right edge, inside the page. */
export type SortMenuPlace = { top: number; right: number };
const GAP = 6;

/** Saved > Foods: the "Sort ⌄" chip at the right end of the tag chips (approved drawing, 24 Dec). `page`: the view the menu is drawn in. */
export function FoodSortButton({ value, open, page, onOpen }: { value: FoodSort; open: boolean; page: ViewRef; onOpen: (at: SortMenuPlace) => void }) {
  const { scheme } = useTheme();
  const chip = foodChipStyle(false, scheme);
  const button = useRef<ComponentRef<typeof View>>(null);
  const label = FOOD_SORTS.find((s) => s.key === value)?.label ?? '';
  // Both are measured the same way and compared: in a page sheet the numbers alone start at the sheet, not the screen.
  const place = () =>
    page.current?.measureInWindow((px, py, pw) =>
      button.current?.measureInWindow((x, y, w, h) => onOpen({ top: y - py + h + GAP, right: px + pw - (x + w) })),
    );
  return (
    <View ref={button} collapsable={false} style={styles.anchor}>
      <Pressable
        onPress={place}
        accessibilityRole="button"
        accessibilityLabel={`Sort, ${label}`}
        accessibilityState={{ expanded: open }}
        testID="add-foods-sort"
        style={({ pressed }) => [chip.box, styles.chip, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={[font(700, 14), chip.text]} maxFontSizeMultiplier={1.4} numberOfLines={1}>
          Sort
        </Text>
        <ChevronIcon size={13} direction="down" />
      </Pressable>
    </View>
  );
}

/** The menu under the chip, over the whole page. Put it last in the page, so it is on top. */
export function FoodSortMenu({ at, value, onChange, onClose }: { at: SortMenuPlace; value: FoodSort; onChange: (sort: FoodSort) => void; onClose: () => void }) {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  return (
    <View style={styles.backdrop} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="add-foods-sort-backdrop" />
      <View style={[styles.menu, at]} testID="add-foods-sort-menu">
        {FOOD_SORTS.map((s) => {
          const on = s.key === value;
          return (
            <Pressable
              key={s.key}
              onPress={() => {
                onChange(s.key);
                onClose();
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
  );
}

const styles = StyleSheet.create({
  anchor: { marginLeft: 'auto' },
  chip: { flexDirection: 'row', gap: 4, paddingHorizontal: 10 },
  backdrop: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: palette.scrim },
  menu: { position: 'absolute', width: 200, padding: 4, borderRadius: 14, borderWidth: 1, borderColor: palette.line, backgroundColor: sheetFill },
  item: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, borderRadius: 10 },
  itemOn: { backgroundColor: palette.surface },
  itemText: { flexShrink: 1 },
});

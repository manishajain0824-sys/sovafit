import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MEAL_TYPES, foodDayLabel, mealTypeForMinutes, type IsoDate } from '@caltracker/shared';
import { pickWhen, pickerDays, whenLabel, type When } from '@/lib/food-logic';
import { chipOnEdge, chipOnFill, chipOnText, contentMaxWidth, palette, pressedOpacity, sheetFill, stickerTheme } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { CaretIcon, CloseIcon } from './icons';

/**
 * "Lunch · Today ▾": when the meal was eaten. Tapping it opens the picker: meal chips and the day (today and the six
 * before). There is no time to pick (b13): the time comes from the meal and the day (see pickWhen). Changes apply as
 * they are made; Done closes.
 */
export function WhenLine({ when, today, onChange, testID = 'meal-when' }: { when: When; today: IsoDate; onChange: (w: When) => void; testID?: string }) {
  const [open, setOpen] = useState(false);
  const label = whenLabel(when, today);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}. Change when`}
        testID={testID}
        style={({ pressed }) => [styles.line, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={font(700, 16)} testID={`${testID}-label`}>
          {label}
        </Text>
        <CaretIcon />
      </Pressable>
      <WhenSheet visible={open} when={when} today={today} onChange={onChange} onClose={() => setOpen(false)} />
    </>
  );
}

function WhenSheet({ visible, when, today, onChange, onClose }: { visible: boolean; when: When; today: IsoDate; onChange: (w: When) => void; onClose: () => void }) {
  const { bigLabel } = useTheme();
  const insets = useSafeAreaInsets();
  const days = pickerDays(today);
  const type = mealTypeForMinutes(when.minutes);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" importantForAccessibility="no" accessibilityElementsHidden />
      <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} accessibilityViewIsModal testID="when-sheet">
        <View style={styles.column}>
          <View style={styles.head}>
            <Text style={[font(800, 20), styles.flex]} accessibilityRole="header">
              When did you eat?
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="when-close" style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}>
              <CloseIcon />
            </Pressable>
          </View>

          <Text style={foodText.overline}>Meal</Text>
          <View style={styles.wrap}>
            {MEAL_TYPES.map((t) => (
              <Chip key={t} label={t} selected={t === type} testID={`when-type-${t}`} onPress={() => onChange(pickWhen(when, { type: t }))} />
            ))}
          </View>

          <Text style={foodText.overline}>Day</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {days.map((d) => (
              <Chip key={d} label={foodDayLabel(d, today)} selected={d === when.day} testID={`when-day-${d}`} onPress={() => onChange(pickWhen(when, { day: d }))} />
            ))}
          </ScrollView>

          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Done" testID="when-done" style={({ pressed }) => [styles.done, pressed && { opacity: pressedOpacity }]}>
            <Text style={[font(800, 17), styles.onPrimary, bigLabel()]}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Chip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  const { hairline } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      testID={testID}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, hairline(), pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(700, 15), selected && styles.onInk]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  scrim: { flex: 1, backgroundColor: palette.onBrand, opacity: stickerTheme.scrimOpacity },
  sheet: { backgroundColor: sheetFill, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 12, paddingHorizontal: 16 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  onInk: { color: chipOnText },
  onPrimary: { color: palette.onPrimary },
  done: { marginTop: 6, minHeight: 52, borderRadius: 26, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});

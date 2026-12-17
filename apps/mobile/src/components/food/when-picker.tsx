import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MEAL_TYPES, foodDayLabel, mealTypeForMinutes, type IsoDate } from '@caltracker/shared';
import { dayChipOf, dayForChip, goToDateLabel } from '@/lib/log-meal-logic';
import { pickWhen, pickerDays, whenLabel, type When } from '@/lib/food-logic';
import { contentMaxWidth, palette, pressedOpacity, sheetFill, stickerTheme } from '@/theme/theme';
import { chipStyle } from '@/components/ui/painter-style';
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

/**
 * Log meal's "when": Today / Yesterday / Go to date chips for the day and the four meal chips. Go to date opens the
 * picker sheet (the last seven days); once a day other than today or yesterday is picked, that chip shows the date.
 * The summary line ("Lunch · Today") stays for screen readers and tests.
 */
export function WhenChips({ when, today, onChange, testID = 'meal-when' }: { when: When; today: IsoDate; onChange: (w: When) => void; testID?: string }) {
  const [open, setOpen] = useState(false);
  const chip = dayChipOf(when.day, today);
  const type = mealTypeForMinutes(when.minutes);
  return (
    <View style={styles.chipsBlock}>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Day">
        <Chip label="Today" selected={chip === 'today'} testID={`${testID}-today`} onPress={() => onChange(pickWhen(when, { day: dayForChip('today', today) }))} />
        <Chip label="Yesterday" selected={chip === 'yesterday'} testID={`${testID}-yesterday`} onPress={() => onChange(pickWhen(when, { day: dayForChip('yesterday', today) }))} />
        <Chip label={goToDateLabel(when.day, today)} selected={chip === 'other'} testID={`${testID}-date`} onPress={() => setOpen(true)} />
      </View>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Meal">
        {MEAL_TYPES.map((t) => (
          <Chip key={t} label={t} selected={t === type} testID={`${testID}-type-${t}`} onPress={() => onChange(pickWhen(when, { type: t }))} />
        ))}
      </View>
      <Text style={[font(500, 13), foodText.muted]} testID={`${testID}-label`}>
        {whenLabel(when, today)}
      </Text>
      <WhenSheet visible={open} when={when} today={today} onChange={onChange} onClose={() => setOpen(false)} />
    </View>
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
  const { hairline, scheme } = useTheme();
  // Selected = the painter chip's tinted fill and accent edge (the same as the N4 selected pills), not just a darker border.
  const on = chipStyle(true, scheme).box;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      testID={testID}
      style={({ pressed }) => [styles.chip, selected && { backgroundColor: on.backgroundColor, borderColor: on.borderColor }, hairline(), pressed && { opacity: pressedOpacity }]}
    >
      <Text style={font(selected ? 800 : 700, 15)}>{label}</Text>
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
  chipsBlock: { gap: 8, marginTop: 4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },
  done: { marginTop: 6, minHeight: 52, borderRadius: 26, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});

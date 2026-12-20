import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MEAL_TYPES, foodDayLabel, mealTypeForMinutes, type IsoDate } from '@caltracker/shared';
import { pickWhen, pickerDays, whenLabel, type When } from '@/lib/food-logic';
import { sheetDays } from '@/lib/log-meal-logic';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { FoodChip } from './food-ui';
import { CalendarIcon, CaretIcon } from './icons';

/**
 * Log meal's title: "Dinner · Yesterday ▾". It says what the food is logged for; tapping it opens a small sheet to
 * change the day or the meal (the day and meal rows that used to sit on the page). The time still comes from the
 * meal and the day (`pickWhen`), exactly as before.
 */
export function LogWhenTitle({ when, today, onChange, testID = 'add-meal-when' }: { when: When; today: IsoDate; onChange: (w: When) => void; testID?: string }) {
  const [open, setOpen] = useState(false);
  const label = whenLabel(when, today);
  return (
    <>
      {/* The screen's heading (VoiceOver's headings rotor) and, inside it, the button that changes it. */}
      <View style={styles.title} accessibilityRole="header">
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Log meal for ${label}. Change day or meal`}
          testID={testID}
          style={({ pressed }) => [styles.titleButton, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[foodText.title, styles.titleText]} numberOfLines={1} testID={`${testID}-label`} maxFontSizeMultiplier={1.3}>
            {label}
          </Text>
          <CaretIcon size={16} />
        </Pressable>
      </View>
      <LogWhenSheet visible={open} when={when} today={today} onChange={onChange} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The sheet: a Day row (today, yesterday, two earlier days, and a calendar button for the rest of the week) and a
 * Meal row. Changes apply as they are made; Done or a tap outside closes. The scrim is a fading sibling behind the
 * sheet, never its parent or a slide-in Modal's inner layer (the dark-backdrop bug, see add-to-card.tsx).
 */
export function LogWhenSheet({ visible, when, today, onChange, onClose }: { visible: boolean; when: When; today: IsoDate; onChange: (w: When) => void; onClose: () => void }) {
  const { bigLabel } = useTheme();
  const insets = useSafeAreaInsets();
  const [calendar, setCalendar] = useState(false);
  const days = sheetDays(today, when.day);
  const shown = new Set(days.map((d) => d.day));
  const rest = pickerDays(today).filter((d) => !shown.has(d));
  const type = mealTypeForMinutes(when.minutes);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="when-backdrop" />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} accessibilityViewIsModal onAccessibilityEscape={onClose} testID="when-sheet">
          <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
          <View style={styles.column}>
            <Text style={foodText.overline} accessibilityRole="header">
              Day
            </Text>
            <View style={styles.days} accessibilityRole="radiogroup" accessibilityLabel="Day">
              {days.map((d) => (
                <DayButton key={d.day} top={d.top} sub={d.sub} selected={d.day === when.day} testID={`when-day-${d.day}`} onPress={() => onChange(pickWhen(when, { day: d.day }))} />
              ))}
              {rest.length > 0 ? (
                <DayButton top={<CalendarIcon size={20} />} sub="Pick" label="Pick another day" expanded={calendar} narrow testID="when-calendar" onPress={() => setCalendar((c) => !c)} />
              ) : null}
            </View>
            {calendar ? (
              <View style={styles.wrap} testID="when-calendar-days">
                {rest.map((d) => (
                  <FoodChip key={d} label={foodDayLabel(d, today)} selected={d === when.day} testID={`when-day-${d}`} onPress={() => onChange(pickWhen(when, { day: d }))} />
                ))}
              </View>
            ) : null}

            <Text style={foodText.overline} accessibilityRole="header">
              Meal
            </Text>
            <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Meal">
              {MEAL_TYPES.map((t) => (
                <FoodChip key={t} label={t} selected={t === type} testID={`when-type-${t}`} onPress={() => onChange(pickWhen(when, { type: t }))} />
              ))}
            </View>

            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Done" testID="when-done" style={({ pressed }) => [styles.done, pressed && { opacity: pressedOpacity }]}>
              <Text style={[font(800, 17), styles.onPrimary, bigLabel()]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** One button of the Day row. The calendar button is a toggle (`expanded`), the days are a choice (`selected`). */
function DayButton({ top, sub, selected, expanded, narrow, onPress, testID, label }: { top: ReactNode; sub: string; selected?: boolean; expanded?: boolean; narrow?: boolean; onPress: () => void; testID: string; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label ?? (typeof top === 'string' ? `${top}, ${sub}` : sub)}
      accessibilityState={expanded === undefined ? { selected: !!selected } : { expanded }}
      testID={testID}
      style={({ pressed }) => [styles.day, narrow && styles.dayNarrow, selected && styles.daySelected, pressed && { opacity: pressedOpacity }]}
    >
      {typeof top === 'string' ? (
        <Text style={[font(700, 14), selected && styles.onPrimary]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}>
          {top}
        </Text>
      ) : (
        top
      )}
      <Text style={[font(500, 12), selected ? styles.onPrimary : foodText.muted]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {sub}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1 },
  titleButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%' },
  titleText: { flexShrink: 1, fontSize: 24, lineHeight: 28 },
  backdrop: { flex: 1, backgroundColor: palette.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: sheetFill, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 12, paddingHorizontal: 16 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 10 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 8 },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, minHeight: 56, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  dayNarrow: { flex: 0.6 },
  daySelected: { backgroundColor: palette.primary, borderColor: palette.primary },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  onPrimary: { color: palette.onPrimary },
  done: { marginTop: 6, minHeight: 52, borderRadius: 26, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});

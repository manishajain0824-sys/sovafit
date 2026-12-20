import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, pressedOpacity, radius, tileFill } from '@/theme/theme';
import { font } from './food-type';

export type DayOrWeek = 'day' | 'week';

const OPTIONS: readonly { key: DayOrWeek; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
];

/**
 * The Food tab's Day | Week switch (mockup v19 screen 1; MJ round 2, comment 2): a pill-shaped darker track with a 1 pt
 * edge; the chosen option is a card-colour pill with a 1.5 pt ink outline; both labels at full strength, so the choice
 * reads by its outline in Light and Dark. Food tab only: other screens keep the shared Segmented control.
 */
export function DayWeekSwitch({ value, onChange }: { value: DayOrWeek; onChange: (v: DayOrWeek) => void }) {
  return (
    <View style={styles.track} accessibilityRole="tablist" accessibilityLabel="Day or week">
      {OPTIONS.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`food-view-${o.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            style={({ pressed }) => [styles.option, on && styles.chosen, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(800, 14), styles.label]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', padding: 3, borderRadius: radius.pill, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.track },
  option: { flex: 1, minHeight: 38, borderRadius: radius.pill, borderWidth: 1.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  chosen: { backgroundColor: tileFill, borderColor: palette.text },
  label: { color: palette.text },
});

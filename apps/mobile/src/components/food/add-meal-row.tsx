import { StyleSheet, Text, View } from 'react-native';

import { addMealRoute, type AddMealKind } from '@/lib/meal-plan-logic';
import { font, foodText } from './food-type';
import { PillButton } from './plan-parts';

const BUTTONS: { kind: AddMealKind; label: string }[] = [
  { kind: 'search', label: 'Search foods' },
  { kind: 'scan', label: 'Scan' },
  { kind: 'photo', label: 'Photo' },
  { kind: 'manual', label: 'Type macros' },
];

/** "Add a meal": one row of four ways to log something that is not on the plan (nutrition mockup 1). */
export function AddMealRow({ day, onGo }: { day: string; onGo: (route: ReturnType<typeof addMealRoute>) => void }) {
  return (
    <View style={styles.wrap} testID="food-add-row">
      <Text style={[font(800, 13), foodText.muted]} accessibilityRole="header">
        Add a meal
      </Text>
      <View style={styles.row}>
        {BUTTONS.map((b) => (
          <PillButton key={b.kind} label={b.label} testID={`food-add-${b.kind}`} onPress={() => onGo(addMealRoute(b.kind, day))} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

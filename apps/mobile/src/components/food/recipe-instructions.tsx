import { StyleSheet, Text, View, type TextInputProps } from 'react-native';
import { RECIPE_LIMITS } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { howToCount } from '@/lib/recipe-steps';
import { palette } from '@/theme/theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';

/** Step 3's hero card, as drawn: the title, the text box and how much of it is used ("176/4,000"). */
export function InstructionsCard({ value, onChange, typing }: { value: string; onChange: (howTo: string) => void; typing: TextInputProps }) {
  const count = howToCount(value);
  return (
    <Card variant="hero" style={styles.card}>
      <Text style={font(800, 16)} accessibilityRole="header">
        Instructions
      </Text>
      <View style={styles.box}>
        <FoodInput
          {...typing}
          testID="recipe-howto-input"
          accessibilityLabel="Instructions"
          value={value}
          onChangeText={onChange}
          maxLength={RECIPE_LIMITS.howToMax}
          autoCapitalize="sentences"
          multiline
          style={[font(500, 15), styles.input]}
        />
        <Text testID="recipe-howto-count" accessibilityLabel={count.spoken} style={[font(500, 12), foodText.muted, styles.count]}>
          {count.shown}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10 },
  box: { borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, overflow: 'hidden' },
  input: { minHeight: 250, lineHeight: 24, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 6, textAlignVertical: 'top' },
  count: { textAlign: 'right', paddingHorizontal: 10, paddingBottom: 8 },
});

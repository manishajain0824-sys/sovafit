import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font, foodText } from '@/components/food/food-type';
import { BarcodeIcon } from '@/components/food/icons';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { palette, pressedOpacity } from '@/theme/theme';

/** Board A5: nothing in the everyday list or the full database. No dead end: create the food or scan its barcode. */
export function NothingFound({ onCreate, onScan }: { onCreate: () => void; onScan: () => void }) {
  const { scheme } = useTheme();
  return (
    <View style={[styles.card, painterCardStyle('l1', scheme)]} testID="food-nothing-found">
      <Text style={font(800, 18)} accessibilityRole="header">
        Nothing found
      </Text>
      <Text style={[font(500, 15), foodText.muted, styles.center]}>Not in the everyday list or the full database.</Text>
      <Pressable onPress={onCreate} accessibilityRole="button" accessibilityLabel="Create a food" testID="nothing-found-create" style={({ pressed }) => [styles.btn, { backgroundColor: palette.primary }, pressed && { opacity: pressedOpacity }]}>
        <Text style={[font(800, 16), { color: palette.onPrimary }]}>+ Create a food</Text>
      </Pressable>
      <Pressable onPress={onScan} accessibilityRole="button" accessibilityLabel="Scan a barcode" testID="nothing-found-scan" style={({ pressed }) => [styles.btn, styles.outline, pressed && { opacity: pressedOpacity }]}>
        <BarcodeIcon />
        <Text style={font(700, 16)}>Scan a barcode</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: 10, paddingVertical: 26, paddingHorizontal: 16, marginHorizontal: 16 },
  center: { textAlign: 'center' },
  btn: { alignSelf: 'stretch', minHeight: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  outline: { borderWidth: 1.5, borderColor: palette.divider },
});

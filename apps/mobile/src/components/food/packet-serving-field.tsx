import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { parsePacketGrams } from '@caltracker/shared';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { Button } from '@/components/ui';
import { inputFill, palette } from '@/theme/theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';

/**
 * For a food that came with no serving of its own (a scan, often): its numbers are per 100 g, so say so, and let the person
 * type the weight on the packet. `onSave` gets the grams; the screen then offers "Packet (34 g)" as a serving.
 */
export function PacketServingField({ onSave }: { onSave: (grams: number) => void }) {
  const [text, setText] = useState('');
  const grams = parsePacketGrams(text);
  return (
    <View style={styles.wrap} testID="packet-serving">
      <Text style={foodText.overline} accessibilityRole="header">
        Packet serving
      </Text>
      <Text style={[font(500, 13), foodText.muted]}>These numbers are per 100 g. Type the weight on the packet to see them per serving.</Text>
      <View style={styles.row}>
        <FoodInput
          testID="packet-grams"
          accessibilityLabel="Packet serving in grams"
          value={text}
          onChangeText={setText}
          placeholder="e.g. 34"
          {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
          wrapStyle={styles.input}
          style={[font(500, 17), styles.box]}
        />
        <Text style={font(700, 15)}>g</Text>
        <Button title="Use" onPress={() => grams !== null && onSave(grams)} disabled={grams === null} testID="packet-use" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { width: 110 },
  // The same box as the Amount and other food inputs (outline, fill, rounded).
  box: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
});

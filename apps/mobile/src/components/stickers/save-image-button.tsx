import { ActivityIndicator, StyleSheet, Text, View, type ColorValue, type StyleProp, type TextStyle } from 'react-native';
import { Button } from '@/components/ui';

/** "Save image" under a sticker: says "Saving…" with the small spinner until the save has finished, and ignores taps meanwhile. */
export function SaveImageButton({ saving, onSave, testID, maxFontScale }: { saving: boolean; onSave: () => void; testID: string; maxFontScale?: number }) {
  return <Button variant="secondary" title={saving ? 'Saving…' : 'Save image'} testID={testID} busy={saving} maxFontScale={maxFontScale} onPress={() => (saving ? undefined : onSave())} />;
}

/**
 * The same words for a button that draws itself (the sticker reveal, in its own size and colours): "Save image", then
 * "Saving…" beside the small spinner until the save has finished.
 */
export function SaveImageLabel({ saving, style, color, testID }: { saving: boolean; style: StyleProp<TextStyle>; color: ColorValue | undefined; testID: string }) {
  if (!saving) return <Text style={style}>Save image</Text>;
  return (
    <View style={styles.busy}>
      <ActivityIndicator size="small" color={color} testID={`${testID}-busy`} />
      <Text style={style}>Saving…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

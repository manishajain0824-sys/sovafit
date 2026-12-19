import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CREATE_ENTRIES, type CreateEntry } from '@/lib/log-meal-logic';
import { contentMaxWidth, palette, pressedOpacity, radius, sheetFill } from '@/theme/theme';
import { font, foodText } from './food-type';

/** The Create button's menu: Custom food, New meal, Type calories. Same shell as the day/meal sheet: a fading sibling scrim. */
export function CreateMenu({ visible, onPick, onClose }: { visible: boolean; onPick: (entry: CreateEntry) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="create-backdrop" />
        <View style={[styles.sheet, { paddingBottom: 12 + insets.bottom }]} accessibilityViewIsModal onAccessibilityEscape={onClose} testID="create-menu">
          <View style={styles.column}>
            <Text style={[foodText.heading, styles.heading]} accessibilityRole="header">
              Create
            </Text>
            {CREATE_ENTRIES.map((e) => (
              <Pressable
                key={e.key}
                onPress={() => onPick(e.key)}
                accessibilityRole="button"
                accessibilityLabel={e.label}
                accessibilityHint={e.hint}
                testID={`create-${e.key}`}
                style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}
              >
                <Text style={font(700, 17)}>{e.label}</Text>
                <Text style={[font(500, 13), foodText.muted]}>{e.hint}</Text>
              </Pressable>
            ))}
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" testID="create-close" style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}>
              <Text style={[font(700, 15), foodText.muted]}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: sheetFill, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 14, paddingHorizontal: 16 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 6 },
  heading: { paddingHorizontal: 4, paddingBottom: 4 },
  row: { minHeight: 60, justifyContent: 'center', gap: 2, paddingHorizontal: 14, borderRadius: radius.tile, backgroundColor: palette.surface },
  close: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

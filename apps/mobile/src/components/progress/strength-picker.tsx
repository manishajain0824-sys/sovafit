import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { strengthPickerSections, type StrengthExerciseLite, type Units } from '@caltracker/shared';
import { TextField } from '@/components/ui';
import { palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';

/**
 * The searchable exercise list for the Strength screen: recently trained first, then every exercise grouped by its
 * primary muscle, each with its heaviest weight.
 */
export function StrengthPicker({
  visible,
  exercises,
  selectedId,
  units,
  onPick,
  onClose,
}: {
  visible: boolean;
  exercises: readonly StrengthExerciseLite[];
  selectedId: string | null;
  units: Units;
  onPick: (exerciseId: string) => void;
  onClose: () => void;
}) {
  const { text, space, radius, sheetTitle } = useTheme();
  const [query, setQuery] = useState('');
  const sections = useMemo(
    () => strengthPickerSections(exercises, query, 5, units).map((s) => ({ title: s.title, data: s.items })),
    [exercises, query, units],
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ padding: space[4], gap: space[3] }}>
          <Divider edge="bottom" />
          <View style={styles.row}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.grow]} accessibilityRole="header">
              Choose an exercise
            </Text>
            <CloseButton testID="strength-picker-close" onPress={onClose} />
          </View>
          <TextField label="Search" testID="strength-picker-search" value={query} onChangeText={setQuery} placeholder="Exercise name" autoCorrect={false} returnKeyType="search" />
        </View>
        <SectionList
          testID="strength-picker-list"
          sections={sections}
          keyExtractor={(item, i) => `${item.exerciseId}-${i}`}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space[4], paddingBottom: space[6] }}
          stickySectionHeadersEnabled={false}
          ListEmptyComponent={<Text style={[text('body'), { paddingTop: space[3] }]}>No exercise matches that.</Text>}
          renderSectionHeader={({ section }) => (
            <Text style={[text('sectionHeading'), { paddingTop: space[4], paddingBottom: space[1] }]} accessibilityRole="header">
              {section.title}
            </Text>
          )}
          renderItem={({ item }) => {
            const on = item.exerciseId === selectedId;
            const best = item.best ? `heaviest ${item.best}` : '';
            return (
              <Pressable
                testID={`strength-pick-${item.name}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.name}${best ? `, ${best}` : ''}`}
                onPress={() => {
                  onPick(item.exerciseId);
                  setQuery('');
                }}
                style={({ pressed }) => [
                  styles.item,
                  { borderRadius: radius.input, paddingHorizontal: space[3], gap: space[2] },
                  on && styles.itemOn,
                  pressed && { opacity: pressedOpacity },
                ]}
              >
                <Divider edge="bottom" />
                <Text style={[text('sectionHeading'), styles.grow]}>{item.name}</Text>
                <Text style={text('caption')}>{best}</Text>
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: sheetFill },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { minHeight: tapTarget.min + 4, flexDirection: 'row', alignItems: 'center' },
  // Selected = ink outline (lime is only for creating).
  itemOn: { borderWidth: 2, borderColor: palette.line },
});

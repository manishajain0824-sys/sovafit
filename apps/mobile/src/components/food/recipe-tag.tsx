import { StyleSheet, Text, View } from 'react-native';
import { PeopleIcon } from '@/components/coach/icons';
import { palette } from '@/theme/theme';
import { font } from './food-type';
import { ChefHatIcon } from './icons';

/** Whose recipe it is (drawing v3): the coach's is filled with the accent, a member's (or "You") is outlined. */
export function RecipeTag({ kind, label, maxScale }: { kind: 'coach' | 'member' | 'you'; label: string; maxScale?: number }) {
  const coach = kind === 'coach';
  const color = coach ? palette.onPrimary : palette.text;
  return (
    <View style={[styles.tag, coach ? styles.coach : styles.member]} testID={`recipe-tag-${kind}`}>
      {coach ? <ChefHatIcon size={14} color={color} /> : <PeopleIcon size={14} color={color} />}
      <Text style={[font(800, 12), styles.words, { color }]} maxFontSizeMultiplier={maxScale}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  coach: { backgroundColor: palette.primary, borderColor: palette.primary },
  member: { backgroundColor: palette.fill, borderColor: palette.divider },
  words: { flexShrink: 1 },
});

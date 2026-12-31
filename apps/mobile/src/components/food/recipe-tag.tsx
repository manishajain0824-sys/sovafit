import { StyleSheet, Text, View } from 'react-native';
import { recipeTagColors } from '@caltracker/design-tokens';
import { PeopleIcon } from '@/components/coach/icons';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { TagDumbbellIcon } from './icons';

/** Whose recipe it is (Luis, 31 Dec 2026): a small blue tag for the coach, a yellow one for a member or "You". */
export function RecipeTag({ kind, label, maxScale }: { kind: 'coach' | 'member' | 'you'; label: string; maxScale?: number }) {
  const { scheme } = useTheme();
  const coach = kind === 'coach';
  const tag = recipeTagColors[scheme][coach ? 'coach' : 'member'];
  return (
    <View style={[styles.tag, { backgroundColor: tag.bg, borderColor: tag.edge }]} testID={`recipe-tag-${kind}`}>
      {coach ? <TagDumbbellIcon size={12} color={tag.text} /> : <PeopleIcon size={12} color={tag.text} />}
      <Text style={[font(700, 12), styles.words, { color: tag.text }]} maxFontSizeMultiplier={maxScale}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 18, paddingLeft: 5, paddingRight: 7, borderRadius: 9, borderWidth: 1 },
  words: { flexShrink: 1, lineHeight: 16 },
});

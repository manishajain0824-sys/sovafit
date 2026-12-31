import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg from 'react-native-svg';
import type { RecipeCategory } from '@caltracker/shared';
import { Card } from '@/components/ui/card';
import { softCornerImage } from '@/components/ui/painter-style';
import { recipeThumbCategory } from '@/lib/shared-recipes-logic';
import { useLargeText } from '@/lib/use-large-text';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { PlateIcon } from './icons';
import { FILTER_ICONS } from './recipe-filter-icons';
import { RECIPE_CARD_TEXT_MAX } from './recipe-row';
import { RecipeTag } from './recipe-tag';

/**
 * The small card of the Shared list (drawing v3 0-shared): picture, name, numbers, whose it is, and "Saved to Mine"
 * beside the tag once I saved it. At large text the picture goes and everything stacks, so no word breaks.
 */
export function SharedRecipeCard({
  name,
  meta,
  categories,
  photoUrl,
  hasPhoto,
  tag,
  saved = false,
  fresh = false,
  onOpen,
  testID,
}: {
  name: string;
  meta: string | null;
  categories: readonly RecipeCategory[];
  photoUrl: string | undefined;
  /** A photo that has no URL yet draws an empty box, not an icon. */
  hasPhoto: boolean;
  tag: { kind: 'coach' | 'member' | 'you'; label: string };
  saved?: boolean;
  /** A coach recipe shared since I last looked. */
  fresh?: boolean;
  onOpen: () => void;
  testID: string;
}) {
  const large = useLargeText();
  const { scheme } = useTheme();
  const category = recipeThumbCategory(categories);
  const icon = category ? FILTER_ICONS[category] : undefined;
  const by = tag.kind === 'coach' ? 'from your coach' : tag.kind === 'you' ? 'shared by you' : `shared by ${tag.label}`;
  return (
    <Card variant="l1" accent style={[styles.card, { backgroundImage: softCornerImage(scheme) }]}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={[name, meta, by, saved ? 'saved to Mine' : null, fresh ? 'just shared' : null].filter(Boolean).join(', ')}
        accessibilityHint="Opens the recipe"
        testID={testID}
        style={({ pressed }) => [styles.main, pressed && { opacity: pressedOpacity }]}
      >
        {large ? null : (
          <View style={styles.thumb}>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : hasPhoto ? null : icon ? (
              <Svg width={28} height={28} viewBox={icon.viewBox} color={palette.text2} accessibilityElementsHidden importantForAccessibility="no">
                {icon.node}
              </Svg>
            ) : (
              <PlateIcon size={28} />
            )}
          </View>
        )}
        <View style={styles.words}>
          <Text style={[font(800, 16), styles.name]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
            {name}
          </Text>
          {meta ? (
            <Text style={[font(700, 13), styles.meta]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
              {meta}
            </Text>
          ) : null}
          <View style={[styles.tags, large && styles.tagsStacked]}>
            <RecipeTag kind={tag.kind} label={tag.label} maxScale={RECIPE_CARD_TEXT_MAX} />
            {saved ? (
              <Text style={[font(700, 12), styles.saved]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
                Saved to Mine
              </Text>
            ) : null}
            {fresh ? (
              <Text style={[font(800, 12), styles.saved]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
                Just shared
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, gap: 0 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 18, paddingRight: 14 },
  thumb: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 3 },
  name: { lineHeight: 21 },
  meta: { lineHeight: 18, color: palette.text2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 3 },
  tagsStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  saved: { color: palette.text2 },
});

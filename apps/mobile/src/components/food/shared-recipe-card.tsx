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
import { PlateIcon, StarIcon } from './icons';
import { FILTER_ICONS } from './recipe-filter-icons';
import { RECIPE_CARD_TEXT_MAX } from './recipe-row';
import { RecipeTag } from './recipe-tag';

/**
 * The small card of the Shared list (drawing v3 0-shared, tags of 31 Dec): whose it is on top, with "Saved to Mine" or
 * "Just shared" beside it, then picture, name and numbers. A coach recipe has its star in the top corner. At large text
 * the picture goes and everything stacks, so no word breaks.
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
  star,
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
  /** A coach recipe can be a favorite; a member's share and a quick recipe cannot. */
  star?: { on: boolean; onToggle: () => void; testID: string };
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
        <View style={[styles.top, large && styles.topStacked, star && (large ? styles.topBesideStarLarge : styles.topBesideStar)]}>
          <RecipeTag kind={tag.kind} label={tag.label} maxScale={RECIPE_CARD_TEXT_MAX} />
          {saved ? (
            <Text style={[font(700, 12), styles.note]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
              Saved to Mine
            </Text>
          ) : null}
          {fresh ? (
            <Text style={[font(700, 12), styles.note]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
              Just shared
            </Text>
          ) : null}
        </View>
        <View style={styles.body}>
          {large ? null : (
            <View style={styles.thumb}>
              {photoUrl ? (
                <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
              ) : hasPhoto ? null : icon ? (
                <Svg width={24} height={24} viewBox={icon.viewBox} color={palette.text2} accessibilityElementsHidden importantForAccessibility="no">
                  {icon.node}
                </Svg>
              ) : (
                <PlateIcon size={24} />
              )}
            </View>
          )}
          <View style={styles.words}>
            <Text style={[font(800, 17), styles.name]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
              {name}
            </Text>
            {meta ? (
              <Text style={[font(700, 13), styles.meta]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
                {meta}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
      {star ? (
        <View style={styles.corner}>
          <Pressable
            onPress={star.onToggle}
            accessibilityRole="button"
            accessibilityLabel={star.on ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
            accessibilityState={{ selected: star.on }}
            testID={star.testID}
            hitSlop={4}
            style={({ pressed }) => [styles.star, pressed && { opacity: pressedOpacity }]}
          >
            <StarIcon filled={star.on} size={large ? 40 : 22} />
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, gap: 0 },
  main: { gap: 6, paddingTop: 9, paddingBottom: 10, paddingLeft: 18, paddingRight: 14 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  topStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  topBesideStar: { paddingRight: 34 },
  topBesideStarLarge: { paddingRight: 44, minHeight: 40 },
  note: { color: palette.text2 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 56, height: 56, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 3 },
  name: { lineHeight: 21 },
  meta: { lineHeight: 18, color: palette.text2 },
  corner: { position: 'absolute', top: 0, right: 3 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

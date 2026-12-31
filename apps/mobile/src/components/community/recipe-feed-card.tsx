import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@caltracker/design-tokens';
import { cardText, type CommunityCard, type Units } from '@caltracker/shared';
import { ChefHatIcon } from '@/components/food/icons';
import { font } from '@/components/food/food-type';
import { RECIPE_CARD_TEXT_MAX } from '@/components/food/recipe-row';
import { Card } from '@/components/ui/card';
import { softCornerImage } from '@/components/ui/painter-style';
import { ChevronIcon } from '@/components/ui/icons';
import { usePushOnce } from '@/lib/use-push-once';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The serif name stops growing earlier, so a long word such as "Mediterranean" still fits the card on one line. */
const NAME_MAX_SCALE = 1.8;

/**
 * A shared recipe on its feed post (share-recipe drawing v2, 6): the accent card with "New recipe", the name, the
 * numbers, the time and servings, and "View recipe". The whole card opens the recipe. The drawing has no photo.
 */
export function RecipeFeedCard({ card, units, authorName }: { card: Extract<CommunityCard, { kind: 'recipe' }>; units: Units; authorName: string }) {
  const push = usePushOnce();
  const { scheme } = useTheme();
  const c = cardText(card, units, authorName);
  const accent = { color: colors[scheme].primary };
  return (
    <Card variant="l1" accent testID="community-card" style={[styles.card, { backgroundImage: softCornerImage(scheme) }]}>
      <Pressable
        onPress={() => push({ pathname: '/recipes/shared/[id]', params: { id: card.shareId } })}
        accessibilityRole="button"
        accessibilityLabel={[c.badge, c.title, ...c.lines, 'View recipe'].filter(Boolean).join(', ')}
        testID="community-recipe-card"
        style={({ pressed }) => [styles.main, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.eyebrowRow}>
          <ChefHatIcon size={18} color={colors[scheme].primary} />
          <Text style={[styles.eyebrow, accent]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
            {c.badge}
          </Text>
        </View>
        <Text style={styles.name} maxFontSizeMultiplier={NAME_MAX_SCALE} testID="community-card-headline">
          {c.title}
        </Text>
        {c.lines.map((l) => (
          <Text key={l} style={[font(700, 13), styles.line]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
            {l}
          </Text>
        ))}
        <View style={styles.view}>
          <Text style={[font(800, 14), accent]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
            View recipe
          </Text>
          <ChevronIcon size={16} color={colors[scheme].primary} />
        </View>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, gap: 0 },
  main: { paddingVertical: 14, paddingLeft: 20, paddingRight: 16, gap: 4 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { flexShrink: 1, fontFamily: fontFamilyFor('sans', 800), fontSize: 12, lineHeight: 16, textTransform: 'uppercase', letterSpacing: 0.96 },
  name: { fontFamily: fontFamilyFor('serif', 700), fontSize: 22, lineHeight: 28, color: palette.text },
  line: { color: palette.text2, lineHeight: 18 },
  view: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, minHeight: 32 },
});

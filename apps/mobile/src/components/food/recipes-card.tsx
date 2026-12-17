import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMacro, type CoachMeal } from '@caltracker/shared';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipesCard } from '@/lib/coach-recipes-logic';
import { painterCardStyle } from '@/components/ui/painter-style';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { PlateIcon } from './icons';

/**
 * Food tab: "Recipes from <coach>" under today's totals and + Add meal (FD1 option A). The three newest recipes as
 * photo tiles (each opens the recipe) and "See all (N)" (the searchable list) when there are more than three; with
 * three or fewer every recipe already shows, so See all is hidden (build 13 review). Hidden when the coach shares none.
 */
export function RecipesCard({ meals, coachName }: { meals: readonly CoachMeal[]; coachName: string | null }) {
  const router = useRouter();
  const { text, space, radius, scheme, colors } = useTheme();
  const card = recipesCard(meals, coachName);
  const [urls, setUrls] = useState<Record<string, string>>({});

  const missingKey = (card?.tiles ?? []).flatMap((m) => (m.photo && !urls[m.photo.thumbPath] ? [m.photo.thumbPath] : [])).join('|');
  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    void coachMealPhotoUrls(missingKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [missingKey]);

  if (!card) return null;
  return (
    <View style={[painterCardStyle('l1', scheme), { gap: space[3] }]} testID="food-recipes-card">
      <View style={styles.header}>
        <Text style={[text('sectionHeading'), styles.flex]} accessibilityRole="header">
          {card.title}
        </Text>
        {card.seeAll ? (
        <Pressable
          testID="food-recipes-see-all"
          accessibilityRole="button"
          accessibilityLabel={card.seeAllLabel ?? undefined}
          onPress={() => router.push('/coach-meals')}
          hitSlop={4}
          style={({ pressed }) => [styles.seeAll, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[text('sectionHeading'), styles.link, { color: colors.accentText }]}>{card.seeAll}</Text>
        </Pressable>
        ) : null}
      </View>
      <View style={[styles.tiles, { gap: space[2.5] }]}>
        {card.tiles.map((m) => {
          const url = m.photo ? urls[m.photo.thumbPath] : undefined;
          const kcal = m.macros.calories === null ? null : formatMacro('calories', m.macros.calories);
          return (
            <Pressable
              key={m.id}
              testID={`food-recipe-${m.name}`}
              accessibilityRole="button"
              accessibilityLabel={[m.name, kcal].filter(Boolean).join(', ')}
              accessibilityHint="Shows the recipe"
              onPress={() => router.push({ pathname: '/coach-meals/[id]', params: { id: m.id } })}
              style={({ pressed }) => [styles.tile, painterCardStyle('nested', scheme), { gap: space[1], padding: space[2] }, pressed && { opacity: pressedOpacity }]}
            >
              <View style={[styles.photo, { borderRadius: radius.input - 4 }]}>
                {url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : m.photo ? null : <PlateIcon size={32} />}
              </View>
              <Text style={text('sectionHeading')} numberOfLines={2}>
                {m.name}
              </Text>
              {kcal ? <Text style={text('caption')}>{kcal}</Text> : null}
            </Pressable>
          );
        })}
        {/* Keep tiles a third wide when there are fewer than three. */}
        {Array.from({ length: 3 - card.tiles.length }, (_, i) => (
          <View key={`gap-${i}`} style={styles.tile} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  seeAll: { minHeight: 44, justifyContent: 'center' },
  link: { textDecorationLine: 'none' },
  tiles: { flexDirection: 'row', alignItems: 'flex-start' },
  tile: { flex: 1 },
  photo: { aspectRatio: 1.2, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
});

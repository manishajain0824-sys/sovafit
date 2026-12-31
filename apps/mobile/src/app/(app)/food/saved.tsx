import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { holdFix, holdReasonLine, holdSummary, suggestedMealForDate } from '@caltracker/shared';
import { AccentCard, CommunityPill, LinkLine } from '@/components/food/community-ui';
import { font, foodText } from '@/components/food/food-type';
import { Button, Card, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { painterCardStyle } from '@/components/ui/painter-style';
import { getSharedSave, setPickedFood } from '@/lib/food-pick';
import { getFoodTarget } from '@/lib/food-target';
import { TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * After Save food with "Share with everyone" on: the food is shared, or it waits for a check and this says why. Either way
 * it is already in the person's own foods. "Add to Breakfast" opens the food with that meal chosen, so the amount can be set.
 */
export default function SavedFoodScreen() {
  const router = useRouter();
  const { scheme } = useTheme();
  const params = useLocalSearchParams<{ day?: string }>();
  const [saved] = useState(getSharedSave);
  const [meal] = useState(() => getFoodTarget()?.meal ?? suggestedMealForDate(new Date()));
  const day = params.day ? { day: params.day } : {};
  const food = saved?.food;
  const n = food?.snapshot.per100g;
  const waiting = saved?.waiting ?? null;
  const fix = waiting ? holdFix(waiting) : null;

  function add() {
    if (!food) return;
    setPickedFood(food);
    router.replace({ pathname: '/food/detail', params: { ...day, meal } });
  }

  return (
    <Screen
      inSheet
      footerLine={false}
      header={
        <View style={styles.header}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            Saved
          </Text>
          <CloseButton testID="saved-close" onPress={() => router.back()} />
        </View>
      }
      footer={
        <View style={styles.footer}>
          {food ? <Button title={`Add to ${meal}`} testID="saved-add" onPress={add} /> : null}
          <Button title="Done" variant="secondary" testID="saved-done" onPress={() => router.back()} />
        </View>
      }
    >
      {food && n ? (
        <>
          <Card variant="hero" style={styles.hero} testID={waiting ? 'saved-waiting' : 'saved-shared'}>
            <CommunityPill kind={waiting ? 'waiting' : 'shared'} scheme={scheme} />
            <Text style={font(800, 18)} accessibilityRole="header">
              {waiting ? 'Saved for you. Not shared yet.' : 'Thanks. It helps others too.'}
            </Text>
            <Text style={[font(500, 15), foodText.muted]}>{waiting ? holdSummary(waiting) : 'Anyone who scans this barcode can now find it. It is marked "added by the community".'}</Text>
          </Card>
          <AccentCard scheme={scheme} icon="barcode" title={food.snapshot.name} line={`${Math.round(n.kcal)} kcal per 100 g · in your foods`} testID="saved-food" />
          {waiting && waiting.length > 0 ? (
            <View style={[painterCardStyle('l1', scheme), styles.why]} testID="saved-why">
              <Text style={font(800, 16)}>Why it is waiting</Text>
              {waiting.map((r) => (
                <Text key={r} style={[font(500, 15), foodText.muted]}>
                  {holdReasonLine(r, n)}
                </Text>
              ))}
              {fix && food.foodId ? <LinkLine title={fix} start testID="saved-check" onPress={() => router.replace({ pathname: '/food/custom', params: { edit: food.foodId ?? '', share: '1', ...day } })} /> : null}
            </View>
          ) : null}
        </>
      ) : (
        <Text style={[font(500, 15), foodText.muted]}>Your food is in Saved &gt; Foods.</Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  hero: { gap: 8 },
  why: { gap: 8 },
  footer: { gap: 10 },
});

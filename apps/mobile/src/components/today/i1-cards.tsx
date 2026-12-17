import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { localToday } from '@caltracker/shared';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/kit-parts';
import { fetchI1Switches, readI1Hidden, writeI1Hidden } from '@/lib/i1-cards-api';
import { NO_SWITCHES, proteinCardVisible, trainingCardText, trainingCardVisible, type I1CardId, type I1Switches } from '@/lib/i1-cards-logic';
import { I1_TEXT, PROTEIN_IDEAS, proteinIdeaAmount } from '@/lib/i1-cards-text';
import { useFood } from '@/lib/use-food';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const ADD_MEAL_HREF = '/food/add';
const FOOD_TAB_HREF = '/food';

/**
 * I1 cards from the coach's automations: the training-day target (names today's planned workout) and a few protein
 * ideas. Each shows only while its automation is ON; "Got it" / "Not today" hides it for today only. Neutral wording,
 * never the client's protein number or a shortfall. Text wraps freely, so it holds at large text sizes.
 */
export function I1Cards({ userId, workoutName }: { userId: string; workoutName: string | null }) {
  const { text, space } = useTheme();
  const router = useRouter();
  const food = useFood();
  const today = localToday();
  const [switches, setSwitches] = useState<I1Switches>(NO_SWITCHES);
  const [hidden, setHidden] = useState<I1CardId[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void Promise.all([fetchI1Switches(), readI1Hidden(userId, today)]).then(([s, h]) => {
        if (!alive) return;
        setSwitches(s);
        setHidden(h);
      });
      return () => {
        alive = false;
      };
    }, [userId, today]),
  );

  const put = (card: I1CardId) => {
    setHidden((h) => (h.includes(card) ? h : [...h, card]));
    void writeI1Hidden(userId, hidden, card, today);
  };

  const view = food && switches.trainingDay ? food.dayTarget(today) : null;
  const kcal = view?.targets?.calories ?? null;
  const showTraining = trainingCardVisible({ switches, hidden, dayKind: view?.kind ?? null, kcal });
  const showProtein = proteinCardVisible({ switches, hidden });
  if (!showTraining && !showProtein) return null;
  const t = showTraining && kcal !== null ? trainingCardText(kcal, workoutName) : null;

  return (
    <View testID="i1-cards" style={{ gap: space[2] }}>
      {t ? (
        <Card variant="hero" testID="i1-training-day" style={{ gap: space[2] }}>
          <Text style={[text('caption'), styles.label]}>{t.label}</Text>
          <Text style={[text('sectionHeading'), styles.title]} accessibilityRole="header">
            {t.body}
          </Text>
          <Text style={[text('body'), styles.muted]}>{t.note}</Text>
          <View style={[styles.row, { gap: space[3] }]}>
            <Pill testID="i1-training-see" variant="action" label={t.primary} onPress={() => router.push(FOOD_TAB_HREF)} />
            <Pill testID="i1-training-dismiss" label={t.dismiss} onPress={() => put('training_day')} />
          </View>
        </Card>
      ) : null}
      {showProtein ? (
        <Card variant="l1" testID="i1-protein-ideas" style={{ gap: space[2] }}>
          <Text style={[text('caption'), styles.label]}>{I1_TEXT.proteinLabel}</Text>
          <Text style={[text('sectionHeading'), styles.title]} accessibilityRole="header">
            {I1_TEXT.proteinTitle}
          </Text>
          <View style={{ gap: space[1] }}>
            {PROTEIN_IDEAS.map((i) => (
              <View key={i.name} style={[styles.row, styles.idea, { gap: space[2] }]}>
                <Text style={[text('body'), styles.ideaName]}>{i.name}</Text>
                <Text style={[text('body'), styles.muted]}>{proteinIdeaAmount(i.grams)}</Text>
              </View>
            ))}
          </View>
          <View style={[styles.row, { gap: space[3] }]}>
            <Pill testID="i1-protein-add" variant="action" label={I1_TEXT.proteinAdd} onPress={() => router.push(ADD_MEAL_HREF)} />
            <Pill testID="i1-protein-dismiss" label={I1_TEXT.proteinDismiss} onPress={() => put('protein_ideas')} />
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  title: { color: palette.text, fontFamily: fontFamilyFor('sans', 800) },
  muted: { color: palette.text2, fontFamily: fontFamilyFor('sans', 500) },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  idea: { justifyContent: 'space-between', flexWrap: 'nowrap' },
  ideaName: { flex: 1, minWidth: 0, color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});

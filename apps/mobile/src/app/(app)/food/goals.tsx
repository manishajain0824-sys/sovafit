import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  MACRO_GRAM_KEYS,
  clientGoalProblems,
  groupNumber,
  kcalFromGrams,
  localToday,
  percentsFromGrams,
  typeIntoGoal,
  type GoalField,
  type GoalTyping,
  type MacroGramKey,
  type NutritionGoal,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { FoodGroup, FoodHero, FoodSkeleton } from '@/components/food/food-ui';
import { segmentStyle, segmentTrackStyle } from '@/components/ui/painter-style';
import { font, foodText } from '@/components/food/food-type';
import { ErrorText, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { fetchMyGoal, saveMyGoal, type MyGoal } from '@/lib/food-api';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useFood } from '@/lib/use-food';
import { useSession } from '@/lib/session';
import { inputFill, palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const NAMES: Record<MacroGramKey, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const digits = (t: string) => Number(t.replace(/[^\d]/g, '')) || 0;

/**
 * My goals (N1, Meals › Goals in the mockup): the active daily goal, which the client may change. Percent and grams are
 * linked (4 / 4 / 9 kcal per gram): change one and the other follows. The coach's numbers stay visible, the coach's
 * floor can't be crossed, and saving tells the coach (old → new and the note) in their notifications.
 */
export default function GoalsScreen() {
  const { text, bigLabel, scheme } = useTheme();
  const router = useRouter();
  const food = useFood();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [loaded, setLoaded] = useState<MyGoal | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [goal, setGoal] = useState<NutritionGoal | null>(null);
  const [mode, setMode] = useState<'percent' | 'grams'>('percent');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  // What is being typed in a box, so "1" on the way to "120" isn't reformatted under the finger, and the goal when
  // typing in that box began (typeIntoGoal applies every keystroke to it, so "2", "20" kcal never wreck the split).
  const [typing, setTyping] = useState<{ text: string; state: NonNullable<GoalTyping['typing']> } | null>(null);

  useEffect(() => {
    if (!me || !workspaceId) return;
    let alive = true;
    fetchMyGoal(me, workspaceId).then(
      (g) => {
        if (!alive) return;
        setLoaded(g);
        setGoal(g.active ?? null);
      },
      (e: unknown) => alive && setLoadError(e instanceof Error ? e.message : "Couldn't load your goals."),
    );
    return () => {
      alive = false;
    };
  }, [me, workspaceId]);

  const percents = goal ? percentsFromGrams(goal) : null;
  const changed = goal !== null && loaded?.active != null && (['calories', ...MACRO_GRAM_KEYS] as const).some((k) => goal[k] !== loaded.active![k]);
  // Below the coach's floor the field turns red and Save is off (the database refuses it too).
  const belowFloor = goal !== null && loaded?.floor != null && goal.calories < loaded.floor;
  const canSave = changed && !belowFloor && !busy;

  function save() {
    if (!goal || !workspaceId) return;
    const all = clientGoalProblems(goal, loaded?.floor ?? null);
    setProblems(all);
    if (all.length > 0) return;
    setBusy(true);
    saveMyGoal(workspaceId, goal, note)
      .then(() => {
        void food?.loadDay(localToday());
        food?.setGoalNotice('Saved. Your coach will see this.');
        router.back();
      })
      .catch((e: unknown) => {
        setProblems([e instanceof Error ? e.message : "Couldn't save your goals. Please try again."]);
        setBusy(false);
      });
  }

  const box = (key: GoalField, value: number, label: string, unit: string, testID: string, opts: { grouped?: boolean; invalid?: boolean } = {}) => (
    <View style={[styles.input, styles.unitBox, opts.invalid && styles.invalid]}>
      <FoodInput
        testID={testID}
        accessibilityLabel={label}
        value={typing?.state.field === key ? typing.text : opts.grouped ? groupNumber(value) : String(value)}
        aria-invalid={opts.invalid ? true : undefined}
        onChangeText={(t) => {
          if (!goal) return;
          const next = typeIntoGoal({ goal, typing: typing?.state ?? null }, key, digits(t));
          setGoal(next.goal);
          if (next.typing) setTyping({ text: t, state: next.typing });
          if (problems.length > 0) setProblems([]);
        }}
        onBlur={() => setTyping(null)}
        {...numericInputProps('whole', Platform.OS === 'ios' && Platform.isPad)}
        wrapStyle={styles.flex}
        maxFontSizeMultiplier={1.3}
        style={[font(800, 18), styles.number]}
      />
      <Text style={[font(700, 14), foodText.muted]} maxFontSizeMultiplier={1.3} numberOfLines={1}>{unit}</Text>
    </View>
  );

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.3}>
            My goals
          </Text>
          <CloseButton testID="goals-cancel" onPress={() => router.back()} />
        </View>
      }
      footer={
        goal ? (
          <View style={styles.footer}>
            {/* Next to Save, so a refused save is seen (below the note it was off screen on every iPhone). */}
            {problems.map((p) => (
              <ErrorText key={p} testID="goals-problem" code="goal_save_failed">
                {p}
              </ErrorText>
            ))}
            <Pressable
              onPress={save}
              disabled={!canSave}
              accessibilityRole="button"
              accessibilityLabel="Save goals"
              accessibilityState={{ disabled: !canSave, busy }}
              testID="goals-save"
              ph-label="food_goals_save"
              style={({ pressed }) => [styles.save, (pressed || !canSave) && { opacity: pressedOpacity }]}
            >
              <Text style={[font(800, 17), styles.onPrimary, bigLabel()]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}>{busy ? 'Saving…' : 'Save goals'}</Text>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      {loadError ? <Text style={text('body')}>{loadError}</Text> : null}
      {!loadError && !loaded ? <FoodSkeleton rows={4} /> : null}
      {loaded && !goal ? (
        <Text style={text('body')} testID="goals-none">
          {food?.coachName ?? 'Your coach'} hasn’t set your goals yet.
        </Text>
      ) : null}
      {goal && percents ? (
        <>
          <FoodHero style={styles.field}>
            <Text style={font(700, 15)}>Daily calories</Text>
            {box('calories', goal.calories, 'Daily calories in kcal', 'kcal', 'goals-calories', { grouped: true, invalid: belowFloor })}
            {loaded?.coach?.calories != null ? <Text style={[font(700, 13), foodText.muted]}>Coach set {groupNumber(loaded.coach.calories)} kcal</Text> : null}
            {loaded?.floor != null ? (
              belowFloor ? (
                <ErrorText testID="goals-floor" code="goal_save_failed">{`Lowest allowed: ${groupNumber(loaded.floor)} kcal (set by your coach).`}</ErrorText>
              ) : (
                <Text style={[font(700, 13), foodText.muted]} testID="goals-floor">
                  Lowest allowed: {groupNumber(loaded.floor)} kcal (set by your coach).
                </Text>
              )
            ) : null}
          </FoodHero>

          <View style={styles.modeRow}>
            <Text style={[font(700, 15), styles.flex]} maxFontSizeMultiplier={1.3}>Macros</Text>
            <View style={styles.editAs}>
            <Text style={[font(700, 14), foodText.muted]} maxFontSizeMultiplier={1.3}>Edit as</Text>
            <View style={[segmentTrackStyle(scheme), styles.segment]} accessibilityRole="radiogroup" accessibilityLabel="Edit macros as">
            {(['percent', 'grams'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMode(m)}
                accessibilityRole="radio"
                accessibilityState={{ selected: mode === m }}
                testID={`goals-mode-${m}`}
                style={[segmentStyle(mode === m, scheme).box, styles.mode]}
              >
                <Text style={[font(700, 14), segmentStyle(mode === m, scheme).text]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}>{m === 'percent' ? '%' : 'grams'}</Text>
              </Pressable>
            ))}
            </View>
            </View>
          </View>

          <FoodGroup>
          {MACRO_GRAM_KEYS.map((k) => (
            <View key={k} style={styles.macroRow}>
              <View style={styles.macroName}>
                <Text style={font(800, 16)} maxFontSizeMultiplier={1.3}>{NAMES[k]}</Text>
                {loaded?.coach?.[k] != null ? <Text style={[font(700, 12), foodText.muted]}>Coach: {Math.round(loaded.coach[k])} g</Text> : null}
              </View>
              <View style={styles.macroBox}>
                {mode === 'percent'
                  ? box(`${k}-pct`, percents[k], `${NAMES[k]} percent`, '%', `goals-${k}-pct`)
                  : box(`${k}-g`, goal[k], `${NAMES[k]} grams`, 'g', `goals-${k}-g`)}
              </View>
              <Text style={[font(700, 14), foodText.muted, styles.other]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3}>{mode === 'percent' ? `${goal[k]} g` : `${percents[k]}%`}</Text>
            </View>
          ))}
          </FoodGroup>
          <Text style={[font(700, 14), foodText.muted]} testID="goals-total" maxFontSizeMultiplier={1.3}>
            Total {percents.protein + percents.carbs + percents.fat}% · {groupNumber(kcalFromGrams(goal))} kcal
          </Text>

          <View style={styles.field}>
            <Text style={font(700, 15)}>Your coach will see this change. Add a note (optional)</Text>
            <FoodInput
              testID="goals-note"
              accessibilityLabel="Note for your coach"
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
              placeholder="e.g. Too hungry on training days."
              style={[font(500, 16), styles.input, styles.note]}
            />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  field: { gap: 6 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 46 },
  note: { minHeight: 80, paddingVertical: 12, textAlignVertical: 'top' },
  // Wraps under Macros when the text is large or the screen narrow, so the toggle never runs past the edge.
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  editAs: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  segment: { gap: 2, flexShrink: 1 },
  mode: { flex: 0, minHeight: 38, minWidth: 48, paddingHorizontal: 14 },
  invalid: { borderColor: palette.error },
  macroRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 12 },
  macroName: { flex: 1, gap: 2 },
  macroBox: { width: 120, flexShrink: 1 },
  other: { minWidth: 64, textAlign: 'right' },
  footer: { paddingTop: 8, gap: 8 },
  save: { minHeight: 52, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },
});

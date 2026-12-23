import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fitChip, localToday, shortDayLabel } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { FitChipView, SwapIcon } from '@/components/food/plan-parts';
import { Button, ErrorText, Screen, Toast } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { FoodCallError } from '@/lib/food-items-api';
import { fetchRecipeBook, pickFromBook } from '@/lib/meal-plan-api';
import { clearPicks, isDone, markDone, usePicks } from '@/lib/meal-plan-picks';
import { MACRO_KEYS, MACRO_LABEL, macroText, pickCalls, planErrorText, reviewPicks, type BookRecipe, type MacroKey } from '@/lib/meal-plan-logic';
import { useMealPlan } from '@/lib/use-meal-plan';
import { macroColor, palette, radius, trackFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const KEY_COLOR: Record<MacroKey, unknown> = { kcal: palette.text, protein: macroColor.protein, carbs: macroColor.carbs, fat: macroColor.fat };

/**
 * Review your picks (mockup 8): "Your day vs your plan" first (the plan bar outlined with light stripes, your picks in the
 * macro colours, a tick or arrow chip per number), then each recipe-book meal with its own fit (a meal that fits is one
 * line), a Swap on each, and a sticky Confirm. Off-plan picks can still be confirmed; targets never change.
 */
export default function ReviewPicksScreen() {
  const router = useRouter();
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string }>();
  const day = (params.day ?? localToday());
  const plan = useMealPlan(day);
  const picks = usePicks();
  const [book, setBook] = useState<BookRecipe[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const assignmentId = plan.data?.assignment.id;
  useEffect(() => {
    if (!assignmentId) return;
    let alive = true;
    void fetchRecipeBook(assignmentId).then((b) => alive && setBook(b), () => undefined);
    return () => {
      alive = false;
    };
  }, [assignmentId]);

  const review = useMemo(() => (plan.view ? reviewPicks(plan.view.plan, book, picks) : null), [plan.view, book, picks]);
  const calls = useMemo(() => (plan.view ? pickCalls(plan.view.plan, picks) : []), [plan.view, picks]);

  async function confirm() {
    if (!plan.data || saving) return;
    setSaving(true);
    setError(null);
    try {
      for (const c of calls) {
        if (isDone(c.itemId)) continue;
        await pickFromBook({ assignmentId: plan.data.assignment.id, day, itemId: c.itemId, picks: c.picks });
        markDone(c.itemId);
      }
      clearPicks();
      router.dismissTo('/food');
    } catch (e) {
      setError(e instanceof FoodCallError ? planErrorText(e.code, e.noSignal) : planErrorText(null, false));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      toast={<Toast message={hint} onHide={() => setHint(null)} testID="review-toast" />}
      footer={
        // A failed confirm says why right above the button, never under it off screen (PR 714 review).
        <View style={styles.footer}>
          {error ? <ErrorText code="meal_plan_save_failed" testID="review-error">{error}</ErrorText> : null}
          <Button title="Confirm picks" testID="review-confirm" busy={saving} disabled={!review?.any || saving} onPress={() => void confirm()} />
        </View>
      }
    >
      <View style={styles.header}>
        <BackButton testID="review-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>{shortDayLabel(day, plan.today)}</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="review-title">
            Review your picks
          </Text>
        </View>
      </View>

      {review ? (
        <>
          <View style={[styles.card, lift()]} testID="review-day">
            <View style={styles.row}>
              <Text style={[font(800, 12), foodText.muted, styles.up, styles.flex]}>Your day vs your plan</Text>
              <View style={styles.key}>
                <View style={styles.keyPlan} />
                <Text style={[font(500, 11), foodText.muted]}>Plan</Text>
                <View style={styles.keyMine} />
                <Text style={[font(500, 11), foodText.muted]}>Your picks</Text>
              </View>
            </View>
            {review.rows.map((r) => (
              <View key={r.key} style={styles.cmr} testID={`review-row-${r.key}`}>
                <View style={styles.row}>
                  <Text style={[font(800, 13), { color: KEY_COLOR[r.key] as string }, styles.flex]}>{MACRO_LABEL[r.key]}</Text>
                  <FitChipView chip={fitChip(r.fit)} onHint={setHint} testID={`review-chip-${r.key}`} />
                </View>
                <View style={styles.bar}>
                  <View style={styles.track}>
                    <View style={[styles.planBar, { width: `${r.planPct}%` }]} />
                  </View>
                  <Text style={[font(700, 13), styles.val]}>{macroText(r.key, r.plan)}</Text>
                </View>
                <View style={styles.bar}>
                  <View style={styles.track}>
                    <View style={[styles.mineBar, { width: `${r.minePct}%`, backgroundColor: KEY_COLOR[r.key] as string }]} />
                  </View>
                  <Text style={[font(700, 13), styles.val]}>{macroText(r.key, r.mine)}</Text>
                </View>
              </View>
            ))}
          </View>

          {review.meals.map((m) => {
            const swap = (
              <Pressable
                onPress={() => router.push({ pathname: '/meal-plan/pick', params: { day, slot: m.slot } })}
                accessibilityRole="button"
                accessibilityLabel={`Swap ${m.slot.toLowerCase()}`}
                testID={`review-swap-${m.slot.toLowerCase()}`}
                hitSlop={4}
                style={styles.swap}
              >
                <SwapIcon size={14} />
                <Text style={font(800, 13)}>Swap</Text>
              </Pressable>
            );
            if (m.picks.length === 0)
              return (
                <View key={m.item.id} style={[styles.card, lift()]} testID={`review-meal-${m.slot.toLowerCase()}`}>
                  <View style={styles.row}>
                    <Text style={[font(700, 15), styles.flex]}>{m.slot}: nothing picked yet</Text>
                    {swap}
                  </View>
                </View>
              );
            const names = m.picks.map((p) => `${p.recipe.name}${p.servings === 1 ? '' : ` x${p.servings}`}`).join(', ');
            return (
              <View key={m.item.id} style={[styles.card, lift()]} testID={`review-meal-${m.slot.toLowerCase()}`}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={[font(800, 12), foodText.muted, styles.up]}>{m.slot}</Text>
                    <Text style={font(800, 15)}>{names}</Text>
                    {m.fits && m.total ? <Text style={[font(500, 13), foodText.muted]}>{Math.round(m.total.kcal)} kcal</Text> : null}
                  </View>
                  {swap}
                  {m.fits ? <FitChipView chip={fitChip({ kind: 'fits' })} onHint={setHint} testID={`review-fit-${m.slot.toLowerCase()}`} /> : null}
                </View>
                {!m.fits && m.fit && m.total ? (
                  <View style={styles.cells}>
                    {MACRO_KEYS.map((k) => (
                      <View key={k} style={styles.cell}>
                        <Text style={[font(800, 11), { color: KEY_COLOR[k] as string }]}>{MACRO_LABEL[k]}</Text>
                        <Text style={font(800, 15)}>{macroText(k, m.total![k])}</Text>
                        <Text style={[font(500, 11), foodText.muted]}>of {macroText(k, m.item[k])}</Text>
                        <FitChipView chip={fitChip(m.fit![k])} onHint={setHint} testID={`review-${m.slot.toLowerCase()}-${k}`} />
                      </View>
                    ))}
                  </View>
                ) : null}
                {m.hint ? (
                  <Text style={[font(500, 13), foodText.muted]} testID={`review-hint-${m.slot.toLowerCase()}`}>
                    {m.hint.text}
                  </Text>
                ) : null}
              </View>
            );
          })}
          <Text style={[font(500, 13), foodText.muted, styles.note]} testID="review-note">
            {'Your targets stay the same. You can confirm even if some meals are off. Your coach sees your picks.'}
          </Text>
        </>
      ) : (
        <Text style={[font(500, 15), foodText.muted]}>{plan.status === 'loading' ? 'Loading…' : 'Nothing to review for this day.'}</Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { gap: 8, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  up: { textTransform: 'uppercase', letterSpacing: 0.6 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Plan = outlined with light stripes (no new colour); picks are solid.
  keyPlan: { width: 14, height: 8, borderRadius: 2, borderWidth: 1.5, borderColor: palette.text2 },
  keyMine: { width: 14, height: 8, borderRadius: 2, backgroundColor: palette.text2, marginLeft: 6 },
  cmr: { gap: 4, paddingTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, height: 12, borderRadius: 6, backgroundColor: trackFill, overflow: 'hidden' },
  planBar: { height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: palette.text2, backgroundColor: 'transparent', borderStyle: 'dashed' },
  mineBar: { height: 12, borderRadius: 6 },
  val: { width: 64, textAlign: 'right' },
  swap: { minHeight: 44, paddingHorizontal: 12, borderRadius: 99, borderWidth: 1.5, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', gap: 5 },
  cells: { flexDirection: 'row', gap: 6 },
  cell: { flex: 1, gap: 2, alignItems: 'flex-start' },
  note: { paddingHorizontal: 4, paddingBottom: 80 },
});

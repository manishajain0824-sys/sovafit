import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { canReport, communityRecipeProblem, recipeMicroRows, recipeStepRuns, recipeTotalMinutes } from '@caltracker/shared';
import { useContentMenu } from '@/components/community/post-item';
import { CategoryChips } from '@/components/food/category-chips';
import { font, foodText } from '@/components/food/food-type';
import { InfoIcon, TickMark } from '@/components/food/icons';
import { RecipeNutritionCard } from '@/components/food/recipe-nutrition-card';
import { FitName, IngredientList, RecipeSteps } from '@/components/food/recipe-parts';
import { RecipeTag } from '@/components/food/recipe-tag';
import { NoSignalIcon, StateCard } from '@/components/food/shared-states';
import { ClockIcon } from '@/components/forms/form-icons';
import { Button, Card, ErrorText, Screen } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { BackButton, RoundButton } from '@/components/ui/nav-buttons';
import { Toast } from '@/components/ui/toast';
import { RecipeShareError } from '@/lib/community-recipes-api';
import { recipePhotoUrls } from '@/lib/recipes-api';
import { makesLine } from '@/lib/recipes-logic';
import { useSession } from '@/lib/session';
import { fetchSharedRecipe, saveSharedRecipe, type SharedRecipe } from '@/lib/shared-recipes-api';
import { SAVED_TOAST, SHARED_GONE, SHARED_OFFLINE, saveFooter, type ReadStatus } from '@/lib/shared-recipes-logic';
import { useCommunity } from '@/lib/use-community';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useLargeText } from '@/lib/use-large-text';
import { palette, pressedOpacity, radius } from '@/theme/theme';

/**
 * Another member's shared recipe (share-recipe drawing v3, screen 5): who shared it, the numbers for one serving, the
 * ingredients and steps, "Save to my recipes" (my own copy in Mine) and "•••" to report or block.
 */
export default function SharedRecipeScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const me = session?.user.id ?? '';
  const { community, coaches, blocked, setBlocked, hideReported } = useCommunity();
  const [share, setShare] = useState<SharedRecipe | null>(null);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [status, setStatus] = useState<ReadStatus>('loading');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // One id per copy: a second tap after a lost answer finds the same recipe instead of making another.
  const newId = useRef(randomUUID());

  const load = useCallback(async () => {
    try {
      const got = await fetchSharedRecipe(id, me);
      setShare(got.share);
      setCopyId(got.copyId);
      setOffline(false);
      setStatus('ready');
    } catch (e) {
      setStatus(e instanceof RecipeShareError && e.noSignal ? 'offline' : 'failed');
    }
  }, [id, me]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // My own share is my own recipe page.
  const mineId = share && share.authorId === me ? share.recipeId : null;
  useEffect(() => {
    if (mineId) router.replace({ pathname: '/recipes/[id]', params: { id: mineId } });
  }, [mineId, router]);

  const photoPath = share?.photo?.path;
  useEffect(() => {
    if (!photoPath) return;
    let alive = true;
    void recipePhotoUrls([photoPath]).then((u) => alive && setPhotoUrl(u[photoPath]));
    return () => {
      alive = false;
    };
  }, [photoPath]);

  // Reported or blocked: back to where I came from, once.
  const left = useRef(false);
  const leave = () => {
    if (left.current) return;
    left.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/recipes');
  };
  const menu = useContentMenu({
    me,
    workspaceId: community?.workspaceId ?? '',
    coaches,
    onChanged: () => void load(),
    onBlocked: (author) => {
      setBlocked(new Set([...blocked, author]));
      leave();
    },
    onReported: (reported) => {
      hideReported(reported);
      if (share) hideReported(share.postId);
      leave();
    },
  });

  async function save() {
    if (!share) return;
    setSaving(true);
    setError(null);
    try {
      setCopyId(await saveSharedRecipe(share, newId.current));
      setToast(SAVED_TOAST);
    } catch (e) {
      if (e instanceof RecipeShareError && e.noSignal) setOffline(true);
      else {
        const problem = communityRecipeProblem('save', e instanceof RecipeShareError ? e.code : '');
        if (problem.newId) newId.current = randomUUID();
        setError(problem.message);
        // It may have stopped being shared: the read says so.
        void load();
      }
    } finally {
      setSaving(false);
    }
  }

  const large = useLargeText();
  const footer = saveFooter({ saved: copyId !== null, saving, offline: offline || status === 'offline', error });
  // The coach reads it here too, but a copy is only for members.
  const canSave = !!share && !mineId && !coaches.has(me);
  const viewer = { userId: me, isCoach: coaches.has(me) };
  const steps = share ? recipeStepRuns(share.howTo, share.howToMarks) : [];
  const minutes = share ? recipeTotalMinutes(share) : null;
  // Pinned above the button at normal sizes; at large text it ends the page instead, or it would fill the screen.
  const note = <Text style={[font(700, 13), styles.note]}>{footer.note}</Text>;

  return (
    <Screen
      toast={<Toast message={toast} onHide={() => setToast(null)} testID="shared-recipe-toast" />}
      footer={
        canSave ? (
          <View style={styles.footer}>
            {footer.error ? (
              <ErrorText testID="shared-recipe-save-error" code="food_add_failed" icon={<InfoIcon size={20} color={palette.error} />}>
                {footer.error}
              </ErrorText>
            ) : null}
            {footer.note && !large ? note : null}
            {footer.kind === 'save' ? (
              <Button title={footer.title} testID="shared-recipe-save" disabled={footer.disabled} busy={saving} onPress={() => void save()} />
            ) : (
              <Pressable
                testID="shared-recipe-saved"
                accessibilityRole="button"
                accessibilityLabel={`${footer.title}. Opens your copy`}
                onPress={() => copyId && router.push({ pathname: '/recipes/[id]', params: { id: copyId } })}
                style={({ pressed }) => [styles.saved, pressed && { opacity: pressedOpacity }]}
              >
                <TickMark size={18} color={palette.text} />
                <Text style={[font(800, 16), styles.savedText]}>{footer.title}</Text>
                <ChevronIcon size={16} color={palette.text2} />
              </Pressable>
            )}
          </View>
        ) : undefined
      }
    >
      <View style={styles.page} testID="shared-recipe-page">
        <View style={styles.top}>
          <BackButton testID="recipe-back" accessibilityLabel="Back" fallback="/recipes" />
          <Text style={[font(800, 15), styles.flex]}>Recipes</Text>
          {share && !mineId && community && canReport(viewer, share.authorId) ? (
            <RoundButton
              onPress={() => menu.open({ kind: 'recipe', id: share.id, authorId: share.authorId, authorName: share.authorName })}
              accessibilityLabel={`More options for ${share.authorName}’s recipe`}
              testID="shared-recipe-menu"
            >
              <Text style={[font(800, 18), styles.dots]} maxFontSizeMultiplier={1}>
                •••
              </Text>
            </RoundButton>
          ) : null}
        </View>

        {share && !mineId ? (
          <>
            {share.photo ? (
              <View style={styles.hero}>
                {photoUrl ? <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors accessibilityLabel={`Photo of ${share.name}`} /> : null}
              </View>
            ) : null}
            <Card variant="hero" testID="recipe-hero" style={styles.heroCard}>
              <RecipeTag kind="member" label={share.authorName} />
              <FitName name={share.name} />
              {share.description ? <Text style={[font(500, 15), foodText.muted]}>{share.description}</Text> : null}
              <View style={styles.meta}>
                {minutes === null ? null : (
                  <>
                    <ClockIcon size={16} color={palette.text} />
                    <Text style={font(700, 14)}>{minutes} min</Text>
                    <Text style={[font(700, 14), foodText.muted]} accessibilityElementsHidden importantForAccessibility="no">
                      •
                    </Text>
                  </>
                )}
                <Text style={font(700, 14)}>{makesLine(share.yieldServings)}</Text>
              </View>
              <CategoryChips categories={share.categories} outlined />
            </Card>
            <RecipeNutritionCard kcal={share.perServing.kcal} protein={share.perServing.protein} carbs={share.perServing.carbs} fat={share.perServing.fat} micros={recipeMicroRows(share.perServing, share.perServing.unknown ?? [])} />
            {share.ingredients.length > 0 ? (
              <IngredientList title={`Ingredients for ${share.yieldServings}`} rows={share.ingredients.map((i, k) => ({ key: `${k}-${i.foodVersionId}`, name: i.name, brand: i.brand, grams: i.grams }))} />
            ) : null}
            {steps.length > 0 ? <RecipeSteps steps={steps} /> : null}
          </>
        ) : status === 'ready' && !share ? (
          <StateCard
            testID="shared-recipe-gone"
            icon={<InfoIcon size={30} color={palette.text2} />}
            title={SHARED_GONE.title}
            body={SHARED_GONE.body}
            button={SHARED_GONE.button}
            onPress={() => router.replace('/recipes')}
          />
        ) : status === 'offline' ? (
          <StateCard testID="shared-recipe-offline" icon={<NoSignalIcon />} title={SHARED_OFFLINE.title} body={SHARED_OFFLINE.body} button={SHARED_OFFLINE.button} onPress={() => void load()} />
        ) : status === 'failed' ? (
          <>
            <ErrorText testID="shared-recipe-error" code="food_list_failed" icon={<InfoIcon size={20} color={palette.error} />}>
              Couldn’t load your recipes. Please try again.
            </ErrorText>
            <Button title="Retry" variant="secondary" testID="shared-recipe-retry" onPress={() => void load()} />
          </>
        ) : (
          <View style={styles.center} testID="shared-recipe-loading">
            <ActivityIndicator color={palette.text2} />
          </View>
        )}
        {canSave && large && footer.note ? note : null}
      </View>
      {menu.element}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { alignItems: 'center', paddingVertical: 40 },
  hero: { height: 180, borderRadius: radius.card, overflow: 'hidden', backgroundColor: palette.fill },
  heroCard: { gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  dots: { letterSpacing: 1 },
  footer: { gap: 8 },
  note: { textAlign: 'center', color: palette.text2 },
  saved: { minHeight: 52, borderRadius: 999, borderWidth: 1.5, borderColor: palette.controlEdge, backgroundColor: palette.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  savedText: { flexShrink: 1 },
});

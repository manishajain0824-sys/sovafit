import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useState } from 'react';
import Svg, { Path } from 'react-native-svg';
import { loadCoachRecipeCount } from '@/lib/coach-recipe-count';
import { coachMealsButton } from '@/lib/coach-meals-button';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { useTheme } from '@/theme/use-theme';
import { BigButton } from './big-button';

function BowlIcon({ size = 20 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colors.primary} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M4 11h16a8 8 0 0 1-16 0z" />
      <Path d="M8 7c0-1.5 1-2 1-3M12 7c0-1.5 1-2 1-3M16 7c0-1.5 1-2 1-3" />
    </Svg>
  );
}

/** "Recipes from <coach> · N" (an outline pill), opening what the coach shares. Hidden when the coach shares nothing. */
export function CoachMealsButton({ firstName }: { firstName: string | null }) {
  const router = useRouter();
  const food = useFood();
  const load = food?.loadCoachMeals;
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  // Only the number is read: opening the Coach screen must not mark recipes as seen. Without signal the last number stays.
  const [recipes, setRecipes] = useState(0);
  // The saved list shows at once; a fresh one loads each time the Coach tab is opened.
  useFocusEffect(
    useCallback(() => {
      void load?.();
      if (userId && workspaceId) void loadCoachRecipeCount(userId, workspaceId, setRecipes);
    }, [load, userId, workspaceId]),
  );
  const button = coachMealsButton((food?.coachMeals.length ?? 0) + recipes, food?.coachName ?? firstName);
  if (!button) return null;
  return (
    <BigButton
      testID="open-coach-meals"
      label={button.label}
      icon={<BowlIcon />}
      tone="secondary"
      badge={button.badge}
      accessibilityLabel={button.accessibilityLabel}
      onPress={() => router.push('/recipes')}
    />
  );
}

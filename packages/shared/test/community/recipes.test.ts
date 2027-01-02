import { describe, expect, it } from 'vitest';
import { recipeMicroRows } from '../../src/nutrition/food-nutrients';
import {
  COACH_RECIPES_TAB,
  COMMUNITY_RECIPES_TAB,
  CardRequest,
  CommunityCard,
  RECIPE_SHARE_DAILY_CAP,
  REPORT_TARGETS,
  cardRequestLabel,
  cardText,
  communityRecipeByLine,
  communityRecipeProblem,
  communityRecipesOn,
  parseCard,
  parseCardRequest,
  parseCommunityRecipe,
  recipeShareState,
  recipeSourceLine,
} from '../../src';

const ID = '00000000-0000-4000-8000-000000000001';
const card = { kind: 'recipe', shareId: ID, name: 'Chicken Burrito Bowl', kcal: 520, proteinG: 42, prepMinutes: 10, cookMinutes: 15, servings: 4, thumbPath: null };

describe('recipe post card', () => {
  it('reads the card the database builds, with or without a photo', () => {
    expect(parseCard(card)).toEqual(card);
    expect(parseCard({ ...card, thumbPath: 'ws/a-b-thumb.webp' })).not.toBeNull();
  });

  it('keeps a card kind it does not know as null, so the rest of the feed still reads', () => {
    expect(parseCard({ kind: 'meal-plan', shareId: ID })).toBeNull();
    expect(parseCard({ ...card, name: '' })).toBeNull();
  });

  it('words the card', () => {
    expect(cardText(CommunityCard.parse(card), 'kg', 'Alex Park')).toEqual({
      badge: 'New recipe',
      title: 'Chicken Burrito Bowl',
      lines: ['520 kcal · 42 g protein per serving', '25 min · Makes 4 servings'],
      stickerKey: null,
      shiny: false,
    });
    expect(cardText(CommunityCard.parse({ ...card, kcal: 519.6, proteinG: 41.5 }), 'lb', 'Alex').lines[0]).toBe('520 kcal · 42 g protein per serving');
  });

  it('words the total time and servings, leaving out a time that was never entered', () => {
    const second = (over: object) => cardText(CommunityCard.parse({ ...card, ...over }), 'kg', 'Alex').lines[1];
    expect(second({ cookMinutes: null })).toBe('10 min · Makes 4 servings');
    expect(second({ prepMinutes: null })).toBe('15 min · Makes 4 servings');
    expect(second({ prepMinutes: null, cookMinutes: null })).toBe('Makes 4 servings');
    expect(second({ prepMinutes: null, cookMinutes: null, servings: 1 })).toBe('Makes 1 serving');
    expect(second({ servings: 2.5 })).toBe('25 min · Makes 2.5 servings');
  });

  it('needs the times and servings the database puts on it', () => {
    for (const key of ['prepMinutes', 'cookMinutes', 'servings'] as const) {
      expect(parseCard(Object.fromEntries(Object.entries(card).filter(([k]) => k !== key)))).toBeNull();
    }
    expect(parseCard({ ...card, servings: 0 })).toBeNull();
    expect(parseCard({ ...card, prepMinutes: -1 })).toBeNull();
  });

  it('is asked for by naming only the share', () => {
    expect(parseCardRequest({ kind: 'recipe', shareId: ID })).toEqual({ kind: 'recipe', shareId: ID });
    expect(CardRequest.safeParse({ kind: 'recipe', shareId: ID, name: 'Mine' }).success).toBe(false);
    expect(CardRequest.safeParse({ kind: 'recipe', shareId: 'nope' }).success).toBe(false);
    expect(cardRequestLabel({ kind: 'recipe', shareId: ID })).toBe('Your recipe');
  });

  it('can be reported like a post or a comment', () => {
    expect(REPORT_TARGETS).toEqual(['post', 'comment', 'recipe']);
  });
});

const nutrients = { kcal: 520, protein_g: 42, carbs_g: 55, fat_g: 15, fiber_g: 8, sugar_g: 4, sat_fat_g: 3, sodium_mg: 600, micros: { iron: 2, addedSugar: 1 } };
const liveRow = {
  id: ID,
  community_id: ID,
  workspace_id: ID,
  author_id: ID,
  recipe_id: ID,
  post_id: ID,
  name: 'Chicken Burrito Bowl',
  description: null,
  how_to: '🍚 Cook the rice.',
  how_to_marks: [{ from: 2, to: 6, style: 'b' }],
  categories: ['chicken', 'lunch', 'a_newer_category'],
  yield_servings: 4,
  cooked_weight_g: null,
  prep_minutes: 25,
  cook_minutes: null,
  photo_path: null,
  photo_thumb_path: null,
  photo_width: null,
  photo_height: null,
  ingredients: [{ food_version_id: ID, name: 'Black beans', brand: null, serving_label: 'g', quantity: 240, grams: 240 }],
  numbers: { total_grams: 1640, grams_per_serving: 410, unknown_nutrients: ['fiber', 'addedSugar'], per_serving: nutrients, per_100g: nutrients },
  source_updated_at: '2026-12-30T10:00:00.000001+00:00',
  shared_at: '2026-12-30T11:00:00+00:00',
  updated_at: '2026-12-30T11:00:00+00:00',
  stopped_at: null,
  stopped_by: null,
  stop_reason: null,
};
const cleared = Object.fromEntries(
  ['name', 'description', 'how_to', 'how_to_marks', 'categories', 'yield_servings', 'cooked_weight_g', 'prep_minutes', 'cook_minutes', 'photo_path', 'photo_thumb_path', 'photo_width', 'photo_height', 'ingredients', 'numbers'].map((k) => [k, null]),
);
const stoppedRow = { ...liveRow, ...cleared, stopped_at: '2026-12-30T12:00:00+00:00', stop_reason: 'coach' };

describe('parseCommunityRecipe', () => {
  it('reads a live share', () => {
    const r = parseCommunityRecipe(liveRow);
    if (!r || r.stopReason !== null) throw new Error('expected a live share');
    expect(r.name).toBe('Chicken Burrito Bowl');
    expect(r.categories).toEqual(['chicken', 'lunch']);
    // The database counts the emoji as 1 character, the app as 2.
    expect(r.howToMarks).toEqual([{ from: 3, to: 7, style: 'b' }]);
    expect(r.photo).toBeNull();
    expect(r.ingredients).toEqual([{ foodVersionId: ID, name: 'Black beans', brand: null, servingLabel: 'g', quantity: 240, grams: 240 }]);
    expect(r.gramsPerServing).toBe(410);
    expect(r.totalGrams).toBe(1640);
    expect(r.perServing).toMatchObject({ kcal: 520, protein: 42, carbs: 55, fat: 15, fiber: 8, satFat: 3, sodium: 600, unknown: ['fiber'] });
    // An unknown added sugar is not shown as a number.
    expect(r.perServing.micros).toEqual({ iron: 2 });
    expect(r.per100g.kcal).toBe(520);
    expect(r.sourceUpdatedAt).toBe(liveRow.source_updated_at);
  });

  it('reads the photo', () => {
    const r = parseCommunityRecipe({ ...liveRow, photo_path: 'a.webp', photo_thumb_path: 'a-thumb.webp', photo_width: 1600, photo_height: 900 });
    expect(r && r.stopReason === null ? r.photo : undefined).toEqual({ path: 'a.webp', thumbPath: 'a-thumb.webp', width: 1600, height: 900 });
  });

  it('reads a stopped share, which has no copy left', () => {
    expect(parseCommunityRecipe(stoppedRow)).toEqual({
      id: ID,
      communityId: ID,
      workspaceId: ID,
      authorId: ID,
      recipeId: ID,
      postId: ID,
      sourceUpdatedAt: liveRow.source_updated_at,
      sharedAt: liveRow.shared_at,
      updatedAt: liveRow.updated_at,
      stopReason: 'coach',
      stoppedAt: stoppedRow.stopped_at,
    });
  });

  it('is null for something else', () => {
    expect(parseCommunityRecipe(null)).toBeNull();
    expect(parseCommunityRecipe({ ...liveRow, name: null })).toBeNull();
  });
});

describe('a shared recipe made before unknown numbers were recorded', () => {
  const zeros = { ...nutrients, fiber_g: 0, sugar_g: 5, sat_fat_g: 0, sodium_mg: 0 };
  const parsed = (unknown_nutrients: string[] | null) => {
    const row = parseCommunityRecipe({ ...liveRow, numbers: { ...liveRow.numbers, unknown_nutrients, per_serving: zeros, per_100g: zeros } });
    if (row === null || row.stopReason !== null) throw new Error('expected a live recipe');
    return row;
  };
  const known = (unknown: string[] | null) => {
    const r = parsed(unknown);
    return Object.fromEntries(recipeMicroRows(r.perServing, r.unsureMicros).map((m) => [m.key, m.known]));
  };

  it('dashes a zero it cannot vouch for and keeps a real total', () => {
    expect(parsed(null).unsureMicros).toBeNull();
    expect(known(null)).toMatchObject({ fiber: false, sugar: true, satFat: false, sodium: false });
  });

  it('shows a zero when the recipe says every number is known', () => {
    expect(known([])).toMatchObject({ fiber: true, sugar: true, satFat: true, sodium: true });
  });
});

describe('recipeShareState', () => {
  const at = (h: number) => `2026-12-30T${String(h).padStart(2, '0')}:00:00+00:00`;
  const share = (stopReason: 'owner' | 'coach' | 'deleted' | null, source: number, shared = source) => ({ stopReason, sourceUpdatedAt: at(source), sharedAt: at(shared) });
  const state = (updated: number, shares: ReturnType<typeof share>[], isSavedCopy = false, reshareBlocked = false) =>
    recipeShareState({ updatedAt: at(updated), isSavedCopy, reshareBlocked }, shares).state;

  it('offers sharing for a recipe never shared, or stopped by its owner', () => {
    expect(state(1, [])).toBe('not_shared');
    expect(state(1, [share('owner', 1)])).toBe('not_shared');
  });

  it('has no share button on a saved copy', () => {
    expect(state(1, [], true)).toBe('saved_copy');
  });

  it('is shared until the recipe changes after the copy was made', () => {
    expect(state(1, [share(null, 1)])).toBe('shared');
    expect(state(2, [share(null, 1)])).toBe('changed');
    expect(state(3, [share(null, 3), share('owner', 1)])).toBe('shared');
  });

  it('after a coach removal, cannot be shared while the database says it is still the removed recipe', () => {
    expect(state(1, [share('coach', 1)], false, true)).toBe('removed');
    // Saved again with no change (or only the notes): newer, still the removed recipe.
    expect(state(2, [share('coach', 1)], false, true)).toBe('removed');
    // Changed back to the removed recipe after sharing another version and stopping it.
    expect(state(4, [share('coach', 1), share('owner', 3, 3)], false, true)).toBe('removed');
    expect(state(2, [share('coach', 1)])).toBe('removed_can_share');
    // Changed, shared again and stopped by the owner: the old removal is history.
    expect(state(4, [share('coach', 1), share('owner', 3, 3)])).toBe('not_shared');
  });

  it('gives back the share the screen acts on', () => {
    const live = share(null, 2);
    expect(recipeShareState({ updatedAt: at(2), isSavedCopy: false, reshareBlocked: false }, [share('owner', 1), live]).share).toBe(live);
    expect(recipeShareState({ updatedAt: at(2), isSavedCopy: false, reshareBlocked: false }, []).share).toBeNull();
  });
});

describe('words', () => {
  it('uses the approved tab words and daily limit', () => {
    expect(COACH_RECIPES_TAB).toBe('From coach');
    expect(COMMUNITY_RECIPES_TAB).toBe('Community');
    expect(RECIPE_SHARE_DAILY_CAP).toBe(10);
  });

  it('names the sharer on a saved copy while they can be seen', () => {
    expect(recipeSourceLine('Alex P.')).toBe('Shared by Alex P.');
    expect(recipeSourceLine(null)).toBe('From your community');
    expect(recipeSourceLine('  ')).toBe('From your community');
    expect(recipeSourceLine('Former member')).toBe('From your community');
  });

  it('marks my own recipe in the Community list', () => {
    expect(communityRecipeByLine({ authorId: 'me', me: 'me', name: 'Alex P.' })).toBe('Your recipe');
    expect(communityRecipeByLine({ authorId: 'you', me: 'me', name: 'Alex P.' })).toBe('Shared by Alex P.');
  });

  it.each([
    ['share', 'cannot_share', "Couldn’t share the recipe. Nothing was shared.", false, false],
    ['share', 'sharing_off', "Couldn’t share the recipe. Nothing was shared.", false, false],
    ['share', 'already_shared', null, true, false],
    ['share', 'removed_by_coach', 'Your coach removed this from Shared. You can share it again after you change it.', true, false],
    ['share', 'share_limit', 'You can share 10 recipes a day.', false, false],
    ['share', 'post_id_used', "Couldn’t share the recipe. Nothing was shared.", false, true],
    ['update', 'not_shared', 'This recipe is no longer shared', true, false],
    ['update', 'Failed to fetch', "Couldn’t update the shared recipe. Please try again.", false, false],
    ['stop', 'not_allowed', "Couldn’t stop sharing. It is still shared.", false, false],
    ['save', 'id_used', "Couldn’t save the recipe. Please try again.", false, true],
    ['save', 'not_allowed', "Couldn’t save the recipe. Please try again.", false, false],
  ] as const)('%s refused with %s', (action, error, message, refresh, newId) => {
    expect(communityRecipeProblem(action, error)).toEqual({ message, refresh, newId });
  });
});

describe('communityRecipesOn (the go-live gate, the same rule as share_community_recipe)', () => {
  it('is on once every phone in use has the build', () => {
    expect(communityRecipesOn({ ios_min_build: 30, community_recipes_min_build: 30 })).toBe(true);
    expect(communityRecipesOn({ ios_min_build: 31, community_recipes_min_build: 30 })).toBe(true);
  });

  it.each([
    [{ ios_min_build: 29, community_recipes_min_build: 30 }],
    [{ ios_min_build: 30, community_recipes_min_build: null }],
    [{ ios_min_build: 30 }],
    [null],
    ['30'],
  ])('is off for %j', (row) => {
    expect(communityRecipesOn(row)).toBe(false);
  });
});

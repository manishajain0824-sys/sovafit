import { mealCardText } from '@caltracker/shared';
import { recipeMediaOf, type DayView, type MobilePlanItem, type RecipeMedia, type SlotView } from './meal-plan-logic';

/** One picture card of My meal plan (mockup v19, screen 2 and its states 2-4). */
export type MealCard = {
  slot: SlotView['slot'];
  view: SlotView;
  title: string;
  line: string;
  /** "Logged", "Swapped", "2 items" or "Choose one"; null for a plain open meal. */
  chip: string | null;
  chipKind: 'logged' | 'swapped' | 'info' | null;
  photoUrl: string | null;
  minutes: number | null;
  recipeId: string | null;
  /** The small round Swap button on the picture: every meal not logged yet, except a recipe-book slot. */
  swap: boolean;
  logged: boolean;
  /** "Planned: Salmon tray bake" under a swapped meal. */
  plannedNote: string | null;
  /** Undo a swap, until the meal is logged. */
  undo: boolean;
  /** A recipe-book slot: the card has "Pick meals" (or "Change picks"). */
  pick: boolean;
  pickLabel: string | null;
  shown: MobilePlanItem[];
};

export function mealCards(view: DayView, media: Record<string, RecipeMedia> | undefined): MealCard[] {
  return view.slots
    .filter((s) => s.items.length > 0)
    .map((s): MealCard => {
      const logged = s.meals.length > 0;
      const text = mealCardText(s.shown.map((i) => ({ name: i.name, kcal: i.kcal, protein: i.protein, altGroup: i.altGroup, pick: i.kind === 'pick' })));
      const first = s.shown.find((i) => i.recipeVersionId) ?? s.shown[0];
      const m = first ? recipeMediaOf(media, first) : { photoUrl: null, minutes: null, recipeId: null };
      const chipKind = logged ? 'logged' : s.swapped ? 'swapped' : text.chip ? 'info' : null;
      return {
        slot: s.slot,
        view: s,
        title: text.title,
        line: text.line,
        chip: logged ? 'Logged' : s.swapped ? 'Swapped' : text.chip,
        chipKind,
        photoUrl: m.photoUrl,
        minutes: m.minutes,
        recipeId: m.recipeId,
        swap: !logged && !s.pick,
        logged,
        plannedNote: s.swapped ? `Planned: ${s.items.map((i) => i.name).join(' and ')}` : null,
        undo: s.swapped && !logged,
        pick: s.pick,
        pickLabel: s.pick ? (s.choice?.kind === 'pick' ? 'Change picks' : 'Pick meals') : null,
        shown: s.shown,
      };
    });
}

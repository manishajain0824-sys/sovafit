// The Recipe Editor's three steps (MJ, 24 Dec 2026): their names, what the main button says, and where the pages sit
// while a finger or a tap moves between them. Pure, so tested; components/food/recipe-steps.tsx draws it.
import { RECIPE_LIMITS, type RecipeStep } from '@caltracker/shared';
import { swipeStep } from './logger-v2-swipe';
import { STEP_MIN_MS, STEP_MS, dragOffset } from './logger-v2-transition';

export const RECIPE_STEPS: readonly { step: RecipeStep; label: string }[] = [
  { step: 1, label: 'Details' },
  { step: 2, label: 'Ingredients' },
  { step: 3, label: 'Instructions' },
];

export const stepLabel = (step: RecipeStep): string => RECIPE_STEPS[step - 1].label;
export const previousStep = (step: RecipeStep): RecipeStep | null => (step === 1 ? null : ((step - 1) as RecipeStep));
export const nextStep = (step: RecipeStep): RecipeStep | null => (step === 3 ? null : ((step + 1) as RecipeStep));

/** "Next: Ingredients"; on the last step the button saves. */
export function mainButtonTitle(step: RecipeStep, busy: boolean): string {
  const next = nextStep(step);
  if (next) return `Next: ${stepLabel(next)}`;
  return busy ? 'Saving…' : 'Save recipe';
}

/** What VoiceOver reads on a step of the bar. */
export function stepSpoken(step: RecipeStep, current: RecipeStep): string {
  return `Step ${step} of ${RECIPE_STEPS.length}, ${stepLabel(step)}${step < current ? ', done' : ''}`;
}

/** Where the row of pages is shifted to while `step` is shown. */
export const stepShift = (step: RecipeStep, width: number): number => (step === 1 ? 0 : -(step - 1) * width);

/** The same while a finger drags: with it, or only a little where there is no step that way. */
export const dragShift = (step: RecipeStep, width: number, dx: number): number => stepShift(step, width) + dragOffset(dx, step > 1, step < 3);

/** The step a let-go swipe lands on: one either way, or the same one. */
export function releasedStep(step: RecipeStep, dx: number, dy: number, vx: number): RecipeStep {
  const way = swipeStep(dx, dy, vx);
  return (way > 0 ? nextStep(step) : way < 0 ? previousStep(step) : null) ?? step;
}

/** How long the rest of a move takes: shorter when the finger already did part of it. */
export function moveMs(from: number, to: number, width: number): number {
  if (width <= 0) return STEP_MIN_MS;
  return Math.round(Math.max(STEP_MIN_MS, Math.min(1, Math.abs(to - from) / width) * STEP_MS));
}

const thousands = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** How much of the Instructions box is used: "176/4,000", counted as the box's own limit counts. */
export function howToCount(text: string): { shown: string; spoken: string } {
  const [used, max] = [thousands(text.length), thousands(RECIPE_LIMITS.howToMax)];
  return { shown: `${used}/${max}`, spoken: `${used} of ${max} characters used` };
}

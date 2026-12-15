/**
 * Weekly split templates as data (workout-logic audit, PR 13): each day is a list of movement-pattern slots that a
 * draft fills with exercises. Draft rules until the head coach signs them off (`signedOff`).
 */

import type { MovementPattern } from '../exercises/patterns';

export type SplitDay = { name: string; slots: readonly MovementPattern[] };
export type SplitTemplate = { id: string; name: string; days: readonly SplitDay[]; signedOff: boolean };

export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type SplitGoal = 'strength' | 'muscle' | 'general';

const day = (name: string, ...slots: MovementPattern[]): SplitDay => ({ name, slots });
const split = (id: string, name: string, days: SplitDay[]): SplitTemplate => ({ id, name, days, signedOff: false });

const FULL_A = day('Full body A', 'squat', 'horizontal_push', 'horizontal_pull', 'hinge', 'core');
const FULL_B = day('Full body B', 'hinge', 'vertical_push', 'vertical_pull', 'lunge', 'carry');
const FULL_C = day('Full body C', 'lunge', 'horizontal_push', 'vertical_pull', 'squat', 'core');
const UPPER_A = day('Upper A', 'horizontal_push', 'horizontal_pull', 'vertical_push', 'vertical_pull', 'isolation');
const UPPER_B = day('Upper B', 'vertical_push', 'vertical_pull', 'horizontal_push', 'horizontal_pull', 'isolation');
const LOWER_A = day('Lower A', 'squat', 'hinge', 'lunge', 'core');
const LOWER_B = day('Lower B', 'hinge', 'squat', 'lunge', 'carry');
const PUSH = day('Push', 'horizontal_push', 'vertical_push', 'isolation', 'isolation', 'core');
const PULL = day('Pull', 'horizontal_pull', 'vertical_pull', 'isolation', 'isolation', 'carry');
const LEGS = day('Legs', 'squat', 'hinge', 'lunge', 'isolation', 'core');

export const SPLIT_TEMPLATES = {
  full_2: split('full_2', 'Full body, 2 days', [FULL_A, FULL_B]),
  full_3: split('full_3', 'Full body, 3 days', [FULL_A, FULL_B, FULL_C]),
  ulf_3: split('ulf_3', 'Upper, Lower, Full body', [UPPER_A, LOWER_A, FULL_B]),
  ppl_3: split('ppl_3', 'Push, Pull, Legs', [PUSH, PULL, LEGS]),
  ul_4: split('ul_4', 'Upper / Lower, 4 days', [UPPER_A, LOWER_A, UPPER_B, LOWER_B]),
  ppl_6: split('ppl_6', 'Push, Pull, Legs, 6 days', [PUSH, PULL, LEGS, PUSH, PULL, LEGS]),
} satisfies Record<string, SplitTemplate>;

/** The template to start a draft from, or null when there is none for that many days (only 2, 3, 4 and 6). */
export function pickSplit(days: number, experience: Experience, goal: SplitGoal): SplitTemplate | null {
  // Anything but a known experienced level counts as a beginner.
  const experienced = experience === 'intermediate' || experience === 'advanced';
  if (days === 2) return SPLIT_TEMPLATES.full_2;
  if (days === 3) {
    if (!experienced) return SPLIT_TEMPLATES.full_3;
    return experience === 'advanced' && goal === 'muscle' ? SPLIT_TEMPLATES.ppl_3 : SPLIT_TEMPLATES.ulf_3;
  }
  if (days === 4) return SPLIT_TEMPLATES.ul_4;
  // Six days is a lot to start on: no template for a beginner.
  return days === 6 && experienced ? SPLIT_TEMPLATES.ppl_6 : null;
}

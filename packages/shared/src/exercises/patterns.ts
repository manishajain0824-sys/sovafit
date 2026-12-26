/**
 * Movement pattern and joint loads of a library exercise, inferred from its name and muscles (workout-logic audit 2a).
 * A guess for hints and balance counts, never a medical judgement; a coach override will win once it is stored (2b).
 * Plain ordered rules: the first pattern that matches wins, so order matters.
 */

import { muscleIdsOf } from './muscle-map';

export const MOVEMENT_PATTERNS = [
  'squat',
  'hinge',
  'lunge',
  'horizontal_push',
  'vertical_push',
  'horizontal_pull',
  'vertical_pull',
  'carry',
  'core',
  'isolation',
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

export const JOINT_LOADS = [
  'knee_flexion',
  'lumbar_axial',
  'lumbar_flexion',
  'shoulder_overhead',
  'shoulder_end_range',
  'wrist',
  'elbow',
  'ankle',
  'neck',
] as const;
export type JointLoad = (typeof JOINT_LOADS)[number];

export type PatternInput = {
  name: string;
  /** The library's muscle words. */
  primaryMuscles?: readonly string[];
  /** free-exercise-db `mechanic`, when known. */
  mechanic?: string | null;
  category?: string | null;
};

const PATTERN_RULES: ReadonlyArray<readonly [RegExp, MovementPattern]> = [
  [/farmer|carry|yoke/, 'carry'],
  [/plank|crunch|sit-?up|leg raise|knee raise|oblique raise|ab roller|rollout|russian twist|pallof|dead bug|bird dog|mountain climber|jackknife|side bend|woodchop/, 'core'],
  [/lunge|step-?up|step-?down|split squat/, 'lunge'],
  [/squat|leg press|thruster|wall ball/, 'squat'],
  [/deadlift|good morning|hip thrust|glute bridge|butt lift|swing|pull[- ]?through|hyperextension|back extension|\bclean\b|snatch/, 'hinge'],
  [/upright.{0,40}row/, 'vertical_pull'],
  [/face pull/, 'horizontal_pull'],
  [/straight-arm|curl|extension|raise|\bfly\b|flye|kickback|pushdown|pressdown|skull ?crusher|shrug|butterfly|crossover|adduct|abduct|pullover/, 'isolation'],
  [/pull-?up|chin-?up|pull-?down|muscle[- ]?up/, 'vertical_pull'],
  [/\brows?\b/, 'horizontal_pull'],
  [/military|overhead|shoulder.{0,40}press|push press|arnold|jerk|handstand/, 'vertical_push'],
  [/bench|push-?ups?\b|chest press|\bdips?\b|floor press/, 'horizontal_push'],
];

/** null: a stretch, cardio or something the rules do not know. */
export function movementPattern({ name: raw, primaryMuscles = [], mechanic, category }: PatternInput): MovementPattern | null {
  const name = raw.trim().replace(/\s+/g, ' ');
  const muscles = muscleIdsOf(primaryMuscles);
  if (category === 'stretching' || category === 'cardio' || /stretch|smr\b/i.test(name)) return null;
  const n = name.toLowerCase();
  for (const [re, pattern] of PATTERN_RULES) if (re.test(n)) return pattern;
  if (muscles.includes('abs')) return 'core';
  if (/press/.test(n)) {
    if (muscles.includes('chest') || muscles.includes('triceps')) return 'horizontal_push';
    if (muscles.includes('shoulders')) return 'vertical_push';
  }
  return mechanic === 'isolation' ? 'isolation' : null;
}

/** null: not known (no pattern), which is not the same as loading nothing. */
export function jointLoads(input: PatternInput): JointLoad[] | null {
  const pattern = movementPattern(input);
  if (pattern === null) return null;
  const n = input.name.trim().replace(/\s+/g, ' ').toLowerCase();
  const muscles = muscleIdsOf(input.primaryMuscles ?? []);
  const is = (re: RegExp) => re.test(n);
  const barbell = is(/barbell|trap bar|smith|sumo|good morning|^romanian/) && !is(/dumbbell|hip thrust|glute bridge/);

  const loads: Record<JointLoad, boolean> = {
    knee_flexion: pattern === 'squat' || pattern === 'lunge' || is(/leg (extension|curl)|sissy|jump/),
    lumbar_axial:
      (barbell && (pattern === 'squat' || pattern === 'lunge' || pattern === 'hinge')) ||
      pattern === 'carry' ||
      is(/bent[- ]over.{0,40}row|t-bar row|military|push press|hack squat|deadlift/),
    lumbar_flexion: is(/crunch|sit-?up|leg raise|knee raise|toe touch|jackknife|russian twist/),
    shoulder_overhead: pattern === 'vertical_push' || (pattern === 'vertical_pull' && !is(/upright/)) || is(/overhead|snatch|jerk|thruster|pullover/),
    shoulder_end_range: is(/\bdips?\b|behind (the )?(neck|head)|upright.{0,40}row|\bfly\b|flye|butterfly|pullover|wide-grip.{0,40}bench|muscle[- ]?up|snatch/),
    wrist: is(/push-?ups?\b|handstand|front.{0,40}squat|\bclean\b|wrist/),
    elbow: is(/\bdips?\b|skull ?crusher|close-grip.{0,40}bench/) || (pattern === 'isolation' && (muscles.includes('biceps') || muscles.includes('triceps'))),
    ankle: pattern === 'squat' || pattern === 'lunge' || is(/calf|jump/),
    neck: is(/neck|shrug|headstand/),
  };
  return JOINT_LOADS.filter((l) => loads[l]);
}

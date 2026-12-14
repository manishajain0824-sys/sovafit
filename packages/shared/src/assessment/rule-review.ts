/**
 * Who has reviewed each finding rule and built-in corrective (workout-logic audit, PR 16). PENDING entries show as
 * drafts to the coach. Sign one by giving it a reviewer and a date: `{ reviewer: 'Name', reviewedOn: 'YYYY-MM-DD' }`.
 * A new rule or built-in needs its own line (the test fails without it), and a changed one goes back to PENDING.
 */

export type RuleReview = { reviewer: string; reviewedOn: string } | null;
const PENDING: RuleReview = null;

export const FINDING_RULE_REVIEW: Readonly<Record<string, RuleReview>> = {
  'ohs.knee_valgus': PENDING,
  'ohs.feet_turn_out': PENDING,
  'ohs.heel_rise': PENDING,
  'ohs.knee_varus': PENDING,
  'ohs.weight_shift': PENDING,
  'ohs.forward_lean': PENDING,
  'ohs.low_back_arch': PENDING,
  'ohs.arms_fall_forward': PENDING,
  'ohs.head_forward': PENDING,
  'sls.knee_valgus': PENDING,
  'sls.pelvic_drop': PENDING,
  'sls.trunk_lateral_lean': PENDING,
  'sls.foot_collapse': PENDING,
  'sls.loses_balance': PENDING,
  'pu.lumbar_sag': PENDING,
  'pu.hip_pike': PENDING,
  'pu.scapular_winging': PENDING,
  'pu.scapular_elevation': PENDING,
  'pu.head_forward': PENDING,
  'shm.shoulder_hike': PENDING,
  'aslr.down_leg_moves': PENDING,
  'aslr.pelvis_moves': PENDING,
  'slhh.hip_rolls_back': PENDING,
  'slhh.leg_drifts_forward': PENDING,
  'slhh.hip_hikes': PENDING,
  'slhh.toes_turn_up': PENDING,
  'wsf.low_back_arch': PENDING,
  'wsf.elbow_bend': PENDING,
  'wsf.arm_drifts_out': PENDING,
  'wsf.shoulder_hike': PENDING,
  'hir.trunk_lean': PENDING,
  'hir.thigh_moves': PENDING,
};

export const CORRECTIVE_REVIEW: Readonly<Record<string, RuleReview>> = {
  'knee_to_wall_ankle_mobilization': PENDING,
  'standing_calf_stretch': PENDING,
  'bent_knee_calf_stretch': PENDING,
  'foam_roll_calves': PENDING,
  'half_kneeling_hip_flexor_stretch': PENDING,
  'half_kneeling_adductor_stretch': PENDING,
  'supine_hamstring_stretch': PENDING,
  'doorway_pec_stretch': PENDING,
  'kneeling_lat_stretch': PENDING,
  'foam_roll_lats': PENDING,
  'thoracic_extension_foam_roller': PENDING,
  'open_book': PENDING,
  'cross_body_stretch': PENDING,
  'sleeper_stretch': PENDING,
  'foam_roll_tfl': PENDING,
  'standing_tfl_stretch': PENDING,
  'upper_trap_stretch': PENDING,
  'childs_pose': PENDING,
  'cat_cow': PENDING,
  'figure_four_stretch': PENDING,
  'foam_roll_glutes': PENDING,
  'banded_lateral_walk': PENDING,
  'side_lying_hip_abduction': PENDING,
  'clamshell': PENDING,
  'glute_bridge': PENDING,
  'single_leg_glute_bridge': PENDING,
  'hip_thrust': PENDING,
  'step_down': PENDING,
  'split_squat': PENDING,
  'single_leg_rdl': PENDING,
  'romanian_deadlift': PENDING,
  'goblet_squat': PENDING,
  'box_squat': PENDING,
  'heel_elevated_goblet_squat': PENDING,
  'dowel_hip_hinge': PENDING,
  'quadruped_rock_back': PENDING,
  'dead_bug': PENDING,
  'front_plank': PENDING,
  'side_plank': PENDING,
  'bird_dog': PENDING,
  'suitcase_carry': PENDING,
  'active_leg_lowering': PENDING,
  'nordic_hamstring_curl': PENDING,
  'standing_calf_raise': PENDING,
  'short_foot': PENDING,
  'single_leg_balance': PENDING,
  'y_balance_reach': PENDING,
  'push_up_plus': PENDING,
  'serratus_punch': PENDING,
  'wall_slide': PENDING,
  'prone_y_raise': PENDING,
  'prone_t_raise': PENDING,
  'side_lying_external_rotation': PENDING,
  'incline_push_up': PENDING,
  'half_kneeling_landmine_press': PENDING,
  'chin_tuck': PENDING,
};

/** True while a finding rule waits for its review (an unknown id too). This record is the only review flag for rules and built-ins. */
export const isDraftRule = (checkpointId: string): boolean => !FINDING_RULE_REVIEW[checkpointId];

export const DRAFT_RULE_NOTE = 'Draft rule: awaiting head coach review';

/** True while a built-in corrective waits for its review (an unknown key too). */
export const isDraftCorrective = (key: string): boolean => !CORRECTIVE_REVIEW[key];

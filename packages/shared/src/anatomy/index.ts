export {
  BODY_AREAS,
  BODY_AREA_IDS,
  BODY_REGIONS,
  MUSCLE_GROUPS,
  MUSCLE_IDS,
  bodyRegion,
  isBodyRegionId,
  isMuscleId,
  muscleGroup,
  regionBothName,
  regionSideLabel,
  regionSideName,
  regionSides,
} from './muscles';
export type { BodyAreaId, BodyRegion, BodyRegionId, BodySide, BodyView, MuscleId } from './muscles';
// The coach site's labelled flag map (map.ts).
export { calloutLayout, flagCalloutPins, flagLabel, flagLabelText, flagMapLabels, mergeColocatedPins, separatePins } from './map';
export type { Callout, CalloutOptions, FlagLabel } from './map';
export {
  FIGURE_AREAS,
  FIGURE_BODY,
  FIGURE_HEIGHT,
  FIGURE_HIT_PAD,
  FIGURE_MUSCLES,
  FIGURE_NEUTRAL,
  FIGURE_WIDTH,
  isMirrored,
  pathBoxCentre,
  pathCentre,
  pinPoints,
  regionOnView,
  viewerLeftSide,
} from './figure';
// MoveKit's body art (MIT): the one source of the map's drawing (figure.ts) and the Planner's coverage figure.
export { BACK_MUSCLE_PATHS, BODY_SILHOUETTES, FRONT_MUSCLE_PATHS, MUSCLE_MAP_HEIGHT, MUSCLE_MAP_VIEWBOX, MUSCLE_MAP_WIDTH } from './movekit-paths';
export type { BodySilhouette, MovekitMuscle, MovekitSide } from './movekit-paths';
export {
  FLAG_NOTE_MAX_LENGTH,
  FLAG_SIDES,
  FLAG_SIDE_LABELS,
  FLAG_TYPES,
  FLAG_TYPE_LABELS,
  defaultFlagSide,
  flagChipSummary,
  flagHeadline,
  flagPlace,
  flagReminderText,
  flagSidesFor,
  openFlagsNewestFirst,
  resolvedFlags,
  validateFlag,
} from './flags';
export type { ClientFlag, FlagCheck, FlagInput, FlagSide, FlagType } from './flags';
export { flagNumbersOn, flagPins, hitTarget, mapTargets, pinOrRegionAt, regionKey } from './map';
export type { MapPin, MapTarget, RegionSide } from './map';
export { MY_FLAG_SIDE_LABELS, flagAddedBy, flagChangeNotice, flagTitle, myFlagSides, openFlagAt, planMyFlagSave, validateMyFlag } from './client-flags';
export type { FlagChange, MyFlag, MyFlagSavePlan } from './client-flags';

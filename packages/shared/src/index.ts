export type { Database } from './database.types';
export { NAME_MAX_LENGTH, compareByLastName, formatFullName, splitFullName } from './names';
export type { PersonName } from './names';
export {
  INVITE_CHANGED_MESSAGE,
  INVITE_RESULT_STATUSES,
  INVITE_CHUNK_SIZE,
  FirstName,
  InviteInput,
  LastName,
  SendInvitesRequest,
  SendInvitesResponse,
} from './invites/schema';
export { clientTestEmail, selfInviteMessage } from './invites/self-invite';
export {
  APP_BUNDLE_ID,
  LEGACY_APP_BUNDLE_ID,
  appleAppId,
  APP_LINK_HOST,
  COACH_HOST,
  APP_SCHEME,
  LEGACY_SITE_HOST,
  SITE_HOST,
  UNIVERSAL_LINK_HOSTS,
  UNIVERSAL_LINK_PATHS,
  appleAppSiteAssociation,
  inviteAppLinks,
  isAppleTeamId,
} from './invites/universal-links';
export {
  ANDROID_APP_SIGNING_SHA256,
  ANDROID_PACKAGE,
  ANDROID_UPLOAD_SHA256,
  androidAssetLinks,
  androidCertFingerprints,
  isSha256Fingerprint,
} from './invites/android-app-links';
export type { InviteResultStatus } from './invites/schema';
export {
  CLIENT_CSV_MAX_ROWS,
  EMAIL_HEADERS,
  FIRST_NAME_HEADERS,
  LAST_NAME_HEADERS,
  NAME_HEADERS,
  clientCsvTemplate,
  parseClientCsv,
} from './invites/csv';
export type { CsvError, ParsedClientCsv } from './invites/csv';
export {
  CARDIO_TRACKING_TYPES,
  FALLBACK_TRACKING_TYPE,
  LIBRARY_TRACKING_TYPES,
  TRACKING_TYPES,
  inferTrackingType,
  isCardio,
  isTrackingType,
  isV2TrackingType,
  libraryKind,
  toPerSide,
  V2_TRACKING_TYPES,
  toLibraryTrackingType,
  toTrackingType,
} from './exercises/tracking';
export type { CardioTrackingType, LibraryTrackingType, PerSide, TrackingType, V2TrackingType } from './exercises/tracking';
export { FREE_EXERCISE_DB_IMAGE_PREFIX, exerciseImageObjectPath, mapFreeExercise } from './exercises/free-exercise-db';
export { CUSTOM_EXERCISE_IMAGE_PREFIX, OWN_EXERCISE_IMAGE_PREFIX, isOwnExerciseImage, ownExerciseImages } from './exercises/own-images';
export {
  EXERCISE_OVERRIDE_PHOTO_BUCKET,
  MAX_OVERRIDE_PICTURES,
  OVERRIDE_PICTURE_COLUMNS,
  isOverridePhotoPath,
  overrideFilesToRemove,
  overridePhotoPath,
  overridePictureColumns,
  overridePictures,
  overrideThumbPath,
  parseOverridePictures,
} from './exercises/override-pictures';
export type { OverridePhotoExt, OverridePicture, OverridePictureColumns } from './exercises/override-pictures';
export { equipmentLabel, workoutEquipment } from './exercises/equipment';
export type { ExerciseInsert, FreeExercise } from './exercises/free-exercise-db';
export { JOINT_LOADS, MOVEMENT_PATTERNS, jointLoads, movementPattern } from './exercises/patterns';
export type { JointLoad, MovementPattern, PatternInput } from './exercises/patterns';
export { LIBRARY_MUSCLE_WORDS, muscleIdsOf } from './exercises/muscle-map';
export type { LibraryMuscleWord } from './exercises/muscle-map';
export { SPLIT_TEMPLATES, pickSplit } from './programs/splits';
export type { Experience, SplitDay, SplitGoal, SplitTemplate } from './programs/splits';
export { sessionReminders, type SessionReminder } from './safety/session-reminder';
export { CAUTION_LEVELS, CONTRAINDICATIONS, CONTRAINDICATION_SOURCE, exerciseCautions } from './safety/contraindications';
export type { CautionLevel, ContraindicationRow, ExerciseCaution, ExerciseCautions } from './safety/contraindications';
export { CORRECTIVE_REVIEW, DRAFT_RULE_NOTE, FINDING_RULE_REVIEW, isDraftCorrective, isDraftRule } from './assessment/rule-review';
export type { RuleReview } from './assessment/rule-review';
export { flagHoldHint } from './progression/flag-hold';
export type { HoldFlag } from './progression/flag-hold';
export { canonicalYoutubeUrl, parseYoutubeUrl, youtubeFormSearchUrl } from './exercises/youtube';
export { CustomExerciseInput, ExerciseOverrideInput, OptionalYoutubeUrl, YOUTUBE_URL_ERROR } from './exercises/schema';
export {
  ACCEPT_INVITE_REASONS,
  AcceptInviteRequest,
  AcceptInviteResponse,
  INVITE_TOKEN_PATTERN,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordBytes,
} from './invites/accept';
export type { AcceptInviteReason } from './invites/accept';
export {
  AGREEMENT_KINDS,
  AGREEMENT_SOURCES,
  CURRENT_AGREEMENT_VERSIONS,
  JoinAgreement,
} from './agreements/versions';
export type { AgreementKind, AgreementSource } from './agreements/versions';
export { currentAgreements, stillToAgree } from './agreements/check';
export type { SavedAgreement } from './agreements/check';
export {
  KG_PER_LB,
  M_PER_MILE,
  distanceUnitFor,
  regionDistanceUnit,
  resolveDistanceUnit,
  unitPrefs,
  weightUnitOf,
  formatClock,
  formatDistance,
  formatDuration,
  formatTotalWeight,
  formatWeight,
  formatSideWeight,
  PER_SIDE_SUFFIX,
  EACH_SUFFIX,
  perSideSuffix,
  setPerSideWording,
  type PerSideWording,
  displayWeight,
  prefillWeightKg,
  setWeightDisplayRounding,
  weightUnitLabel,
  fromKg,
  groupThousands,
  fromMeters,
  kgToInput,
  clockTyping,
  parseClock,
  toKg,
  toMeters,
} from './units/units';
export type { DistanceUnit, UnitPrefs, Units, UnitsLike } from './units/units';
export { parseDecimalText } from './units/decimal';
export {
  IsoDateSchema,
  addDays,
  diffDays,
  isoWeekday,
  localDateOf,
  zonedParts,
  localToday,
  monthGrid,
  programDayToDate,
  programEndDate,
  startOfWeek,
} from './dates/dates';
export type { IsoDate, ZonedParts } from './dates/dates';
export {
  MONTHS_SHORT,
  WEEKDAYS_SHORT,
  formatDateTime,
  formatDayDate,
  formatPlainDay,
  formatTimeOfDay,
  formatWeekRange,
  formatWeekdayDay,
  MONTHS_LONG,
  WEEKDAYS_LONG,
  formatPlainDayMonth,
  formatPlainDayMonthYear,
  formatPlainLongDay,
  formatPlainMonth,
  formatPlainWeekday,
  formatRelativeDay,
  formatRelativeInstantDay,
  formatPlainDayInYear,
  formatPlainDayMonthInYear,
  formatPlainLongWeekday,
  formatNearDay,
  dayTile,
  formatWeekdayWord,
  nearDayWord,
  groupByLocalDay,
} from './dates/format';
export type { DayGroup } from './dates/format';
export {
  CALENDAR_VIEWS,
  DEFAULT_CALENDAR_VIEW,
  calendarRange,
  coveringRange,
  isCalendarView,
  shiftMonth,
  stepCalendar,
  switchAnchor,
} from './dates/calendar-range';
export type { CalendarRange, CalendarView } from './dates/calendar-range';
export { SWIPE_MIN_PX, calendarSwipeStep, phoneCalendarDay } from './dates/calendar-phone';
export { lastAndNextWorkout, type DatedWorkout } from './dates/last-next-workout';
export { calendarDayState, weekWorkoutCounts } from './dates/week-summary';
export type { CalendarDayState, WeekWorkoutCounts, WorkoutState } from './dates/week-summary';
export { busyLabel, planStatus, plannedLabel, quickDays, type PlanStatus } from './dates/quick-days';
export type { QuickDay, QuickDayOptions } from './dates/quick-days';
export {
  BLOCK_KINDS,
  SET_TYPES,
  WorkoutBlockDoc,
  WorkoutDoc,
  WorkoutExerciseDoc,
  WorkoutSectionDoc,
  WorkoutSetDoc,
  WorkoutSubstituteDoc,
  MAX_SUBSTITUTES,
  parseWorkoutDocLenient,
  substituteSetProblems,
  AMRAP_MAX_EXERCISES,
  AMRAP_MAX_ROUND_REPS,
  AMRAP_MAX_SECONDS,
  AMRAP_MIN_SECONDS,
  AmrapPlan,
  amrapTargetReps,
} from './workouts/schema';
export { MAX_CHOICE_OPTIONS, MIN_CHOICE_OPTIONS, SECTION_PRESETS, countExercises, sectionPlace, sectionRuns } from './workouts/sections';
export {
  MAX_SECTION_TYPES,
  MAX_SECTION_TYPE_NAME,
  sectionMenuNames,
  sectionTypesFromRow,
  sectionTypesProblem,
  sectionTypesToRow,
} from './workouts/section-types';
export type { SectionType } from './workouts/section-types';
export { blockSetRange, logBlockSetRange, logSetCount, planSetRange, setProgressText, setRangeNumber, setRangeText, skippedSetCount } from './workouts/set-count';
export type { SetRange } from './workouts/set-count';
export type { SectionRun } from './workouts/sections';
export type { BlockKind, SetType } from './workouts/schema';
export { groupDropSets, setLabels } from './workouts/drop-sets';
export { SET_KINDS, SET_KIND_NAMES, setKindOf, setKindPatch, singleReps, withSingleReps } from './workouts/set-kinds';
export type { SetKind } from './workouts/set-kinds';
export { WORKOUT_BUILDER_SELECT, WORKOUT_TREE_SELECT, workoutRowToDoc } from './workouts/tree';
export {
  autoFillSource,
  exercisesWithoutValues,
  fillEmptySets,
  filledToast,
  followSource,
  followerHint,
  followsSource,
  markClientPicks,
  missingValuesText,
  showsAutoFilled,
  showsClientPicks,
} from './workouts/autofill';
export type { BlankExercise } from './workouts/autofill';
export { setHasAnyValue } from './workouts/set-values';
export { isOneImplement, loggedWeightEach, weightIsEach, withWeightBasis } from './workouts/weight-basis';
export type { WorkoutTreeRow, WorkoutTreeSetRow, WorkoutTreeSubstituteRow } from './workouts/tree';
export {
  TARGET_FIELDS,
  TRACKING_TYPE_LABELS,
  fitSetTargets,
  formatRest,
  formatSetTarget,
  formatSetsSummary,
  targetFieldsFor,
  trackingTypeLabel,
  countsWeightTimesReps,
} from './workouts/targets';
export { workoutPreview } from './workouts/preview';
export { anyTimeEyebrow, anyTimeStatus, anyTimeStatusText, canShare, canTakeBack, nextPlannedDay, plannedCopyForStart, sortAnyTime } from './workouts/any-time';
export type { AnyTimeItem, AnyTimePlannedCopy, AnyTimeSession, AnyTimeStatus } from './workouts/any-time';
export { addedWorkoutPlan, addedWorkoutRefusal, addedWorkoutRows, addedWorkoutState, addedWorkoutVisible } from './workouts/added';
export type { AddedSourceKind, AddedWorkoutLine, AddedWorkoutLog, AddedWorkoutRow, AddedWorkoutState } from './workouts/added';
export {
  MAX_INCLINE_PCT,
  MAX_LEVEL,
  formatLevel,
  levelInput,
  parseLevel,
  cardioSpeed,
  formatIncline,
  inclineInput,
  parseIncline,
  roundIncline,
  rowWords,
  startingRows,
} from './workouts/cardio';
export type { CardioSpeed } from './workouts/cardio';
export { exerciseSummaryLine, workoutSummaryRows } from './workouts/summary';
export { BAR_MAX_HEIGHT, buildSummaryView, compareCard, exerciseRows, exerciseRowsFromTallies, summaryHero, summarySentence, summaryStats, summaryTone } from './workouts/summary-view';
export { summaryPictureLine } from './workouts/summary-picture';
export type { BigTotalView, CompareBar, CompareCardView, ExerciseRowView, StatsView, SummaryHeroView, SummaryTone, SummaryView } from './workouts/summary-view';
export { shareAvailable, shareCanPost, shareRequestFor, summaryOnly } from './community/share-choice';
export type { ShareTicks } from './community/share-choice';
export { SHARE_EXERCISES_MAX, ShareExercise, ShareExercises, ShareSummary, shareSummary, shareSummaryView } from './community/share-summary';
export { compareTallies, compareWithLastSession, totalCompareFrom } from './workouts/session-compare';
export type { CompareOptions, CompareStatus, ExerciseCompare, LastSessionCompare, SessionTotalCompare, TotalSide } from './workouts/session-compare';
export type { WorkoutSummaryRow } from './workouts/summary';
export { blockBadges, blockMarks, supersetLetter } from './workouts/badges';
export type { BlockMark } from './workouts/badges';
export { MAX_SUPERSET_EXERCISES, supersetExerciseMark } from './workouts/superset-marks';
export type { ExerciseTone } from './workouts/superset-marks';
export { blockCollapsedSummary, exerciseCollapsedLine, stepReps, stepWeight, substituteSetsLine, weightStep } from './workouts/collapsed';
export type { CollapsedBlock } from './workouts/collapsed';
export {
  DEFAULT_REPS,
  QUICK_REPS,
  REST_PRESETS,
  applyToAllPatches,
  setLineParts,
  stepRepsFrom,
  stepSource,
  stepWeightFrom,
} from './workouts/set-editor';
export type { SetValuesPatch } from './workouts/set-editor';
export type { PreviewLine, WorkoutPreview } from './workouts/preview';
export {
  addDrop,
  addExerciseToSuperset,
  addRound,
  canAddRound,
  addSet,
  addStraightBlock,
  addStraightBlocks,
  addSuperset,
  addChoice,
  addChoiceOption,
  addSection,
  BUILDER_SETS,
  canJoinWithNext,
  exerciseRestOff,
  joinWithNext,
  keepRestOff,
  reorderBlocks,
  rememberRests,
  restOffForNewExercises,
  restoreRests,
  setExerciseRest,
  splitSuperset,
  MAX_SETS,
  emptyWorkout,
  MAX_BLOCKS,
  moveBlock,
  moveBlockToSection,
  moveSection,
  removeSection,
  renameSection,
  removeBlock,
  removeExercise,
  removeRound,
  removeSet,
  replaceExercise,
  setShowsRest,
  updateSet,
  editSet,
  addSubstitute,
  addSubstituteDrop,
  addSubstituteSet,
  removeSubstitute,
  removeSubstituteSet,
  substituteSetShowsRest,
  updateSubstitute,
  updateSubstituteSet,
  toggleExerciseMeasurement,
  updateExerciseOptions,
} from './workouts/doc-ops';
export type { RestMemory } from './workouts/doc-ops';
export { removedLabel, restoreProblem, restoreRemoved } from './workouts/restore-removed';
export type { RestoreProblem } from './workouts/restore-removed';
export { applyReorder, canStepEntry, entrySections, moveBlockEntry, moveSectionEntry, reorderEntries, stepEntry } from './workouts/reorder';
export type { ReorderEntry } from './workouts/reorder';
export {
  MEASUREMENTS,
  MEASUREMENT_NAMES,
  applyExercisePrefs,
  showsWeightPerSide,
  canPickMeasurements,
  effectiveTrackingType,
  exerciseBadges,
  measurementsLabel,
  measurementsOf,
  setColumns,
  measurementSwapHint,
  toggleMeasurement,
  trackingTypeOf,
} from './workouts/measurements';
export type { ExercisePrefs, Measurement, SetColumn, SetColumnField } from './workouts/measurements';
export { TEMPO_MESSAGE, TEMPO_PATTERN, TEMPO_PLACEHOLDER, parseTempo, tidyTempo, validTempo } from './workouts/tempo';
export type { TempoResult } from './workouts/tempo';
export type { ExerciseOptionsPatch, ExercisePick, SubstitutePatch } from './workouts/doc-ops';
export { COPY_SUFFIX, copyName, duplicateWorkoutDoc } from './workouts/duplicate';
export {
  baseWorkoutName,
  isProgramCopy,
  parseLoadKg,
  parseReps,
  plannerColumn,
  plannerRow,
  programCopyName,
  repeatedExerciseIds,
  setSetsAndReps,
  setsAndRepsError,
  setsAndRepsOf,
  programWeekDays,
} from './workouts/planner';
export type { PlannerColumn, PlannerRow, PlannerSection, RepsInput } from './workouts/planner';
export { duplicateRow, moveRowToDoc, renameDoc, shiftRow } from './workouts/planner-actions';
export { copySlotTo, copyWeek, followingWeeks, slotsInWeeks } from './programs/grid';
export type { PlanCell, PlanSlot } from './programs/grid';
export { AssignProgramInput, PROGRAM_WEEKS_MAX, ProgramInput, ScheduleWorkoutInput } from './programs/schema';
export { programClashes } from './programs/clashes';
export {
  ASSIGN_MAX_CLIENTS,
  AssignToClientsInput,
  assignSummary,
  copyDefaultDate,
  filterClients,
  nextFreeDay,
  nextMonday,
  shareWithSummary,
  workoutClashes,
} from './programs/assign-targets';
export { PICKER_HINT_SIZE, pickerSections, workoutHints } from './programs/picker-hints';
export type { WorkoutHints } from './programs/picker-hints';
export { isLiveWorkout, liveSyncStatus, liveSyncWindow, planLiveSync } from './programs/live-sync';
export type { LiveSyncAssignment, LiveSyncCopy, LiveSyncPlan, LiveSyncSlot } from './programs/live-sync';
export type { ProgramClash } from './programs/clashes';
export {
  BAD_TODAY_ERROR,
  PAST_DATE_ERROR,
  PROGRAM_START_DAYS_BACK,
  PROGRAM_START_ERROR,
  earliestProgramStart,
  isPlausibleToday,
  programStartError,
  scheduleDateError,
} from './programs/date-rules';
export {
  LOG_STATUSES,
  MAX_LOG_BLOCKS,
  LogBlockDoc,
  LogExerciseDoc,
  LogSetDoc,
  LogSetTarget,
  LogSubstituteOption,
  LogSwap,
  LogSwapSnapshot,
  WorkoutLogDoc,
  parseLogSubstituteOptionLenient,
  parseLogSwapSnapshotLenient,
  parseWorkoutLogDocLenient,
  AMRAP_MAX_ROUNDS,
  AmrapLap,
  AmrapLog,
  AmrapState,
  amrapLogRepsOver,
  amrapStateProblems,
  amrapsLost,
} from './logs/schema';
export type { LogStatus } from './logs/schema';
export {
  AMRAP_CLOCK_SKEW_MS,
  AMRAP_GUARD_MS,
  AMRAP_MAX_TOTAL,
  amrapClock,
  amrapDone,
  amrapEndDraft,
  amrapKey,
  amrapLabel,
  amrapRoundReps,
  amrapRoundTimes,
  amrapScoresOf,
  amrapSetDone,
  applyAmrapEnd,
  canSaveAmrap,
  compareAmrap,
  draftRounds,
  draftTotal,
  endAmrap,
  fixAmrapClock,
  hasOwnReps,
  hasOwnRepsWith,
  isAmrap,
  pauseAmrap,
  resumeAmrap,
  roundsText,
  saveAmrap,
  setRoundReps,
  startAmrap,
  stopAmrapClocks,
  tapRound,
  amrapAlarmAt,
  amrapClockSkew,
  checkAmrapClocks,
} from './logs/amrap';
export { amrapHistoryOf, amrapOnlyText, amrapResultOf, amrapResultText, amrapSummaryCards, logCountFacts, summaryShape } from './logs/amrap-view';
export type { AmrapHistoryEntry, AmrapSummaryCard } from './logs/amrap-view';
export type { ClockBaseline } from './logs/amrap';
export type { AmrapClock, AmrapCompare, AmrapEndDraft, AmrapPhase, AmrapScore } from './logs/amrap';
export { doneBeforeSwapSetIds, isAssistedName, liftedBeforeSwapSetIds, weightReadsEach } from './logs/swap-weight';
export { emptyLog, planWeightPerSide, startLogFromWorkout } from './logs/start';
export { failureSetsLine, failureSetsParts } from './logs/failure-sets';
export type { FailurePart } from './logs/failure-sets';
export { loggedWorkoutDoc } from './logs/to-library';
export type { LoggedWorkoutDocResult } from './logs/to-library';
export {
  PAST_WORKOUT_CHOICES,
  canSwapFromPast,
  lastDoneLabel,
  pastWorkoutChoices,
  plannedSwapNote,
  swapHeadline,
  swapLogEmpty,
  swapLogFromPast,
  copiedBlocks,
  swapStatusNote,
  withUsableExercises,
} from './logs/workout-swap';
export type { ExerciseUsable, PastWorkout, PlannedSwapKind, PlannedSwapNote, SwapStatusNote } from './logs/workout-swap';
export {
  COACH_CHOICE_WEEKS,
  coachChoiceRange,
  coachChoiceWhen,
  didItLabel,
  followedPlan,
  isChanged,
  linkedPlanExerciseIds,
  logFromCoachPlan,
  planChanges,
  planChangesLine,
  planChangesParts,
  planExerciseCount,
  workoutPickerGroups,
} from './logs/workout-picker';
export type { CoachChoice, LogShape, PastLogInput, PlanChanges, PlanShape, PlannedChoiceInput, RepeatChoice } from './logs/workout-picker';
export { describePlanChanges, planChangeChip, planChangeItems } from './logs/plan-change-list';
export type { DescribedChange, PlanChangeDescription, PlanChangeItem, PlanChangeKind } from './logs/plan-change-list';
export { canStartSessionOn, coachSessionState, completeAllOpenSets, completeAllSets, isLoggedByCoach, loggerKind } from './logs/coach-session';
export { logReviewByLog } from './logs/review';
export type { LogReview } from './logs/review';
export { rebaseEdits } from './logs/rebase';
export { draftConflicts, draftEdits, keepServerAmraps } from './logs/draft-edits';
export type { LogEdit } from './logs/rebase';
export type { CoachSessionState, LoggerKind, SessionLog } from './logs/coach-session';
export { LOG_TREE_SELECT, logRowToDoc } from './logs/tree';
export type { LogTreeRow, LogTreeSetRow } from './logs/tree';
export {
  activeSwap,
  addLogDrop,
  addLogExercise,
  addLogExerciseToSuperset,
  canAddToSuperset,
  canSplitFromSuperset,
  canSupersetWithNew,
  setEachSide,
  splitFromSuperset,
  supersetWithNewExercise,
  supersetPartners,
  supersetWith,
  supersetWithNext,
  supersetWithNextName,
  supersetWithNextTarget,
  SUPERSET_FULL,
  addLogSet,
  MAX_LOG_SETS,
  completeSet,
  completeSetWith,
  dropParentId,
  discardLog,
  finishLog,
  pickChoice,
  removeLogExercise,
  reopenLog,
  removeLogSet,
  setExerciseNote,
  setLogNotes,
  stepActual,
  swapLogExercise,
  toggleSet,
  undoSwapLogExercise,
  uncompleteSet,
  updateActual,
} from './logs/ops';
export type { ActualPatch } from './logs/ops';
export { replayIds } from './logs/replay-ids';
export { FEELINGS, LOG_NOTES_MAX, composeFinishNotes, readFinishNotes } from './logs/finish-note';
export type { Feeling } from './logs/finish-note';
export {
  coachLine,
  formatLastResult,
  formatLogDuration,
  formatLogDurationShort,
  formatLogSetTarget,
  formatLogVolume,
  formatResult,
  planSummary,
  openPick,
  stepName,
} from './logs/format';
export { stepSetValue } from './logs/steppers';
export type { StepField } from './logs/steppers';
export type { ResultSet, WeightOpts } from './logs/format';
export { EMPTY_VALUES, lastTimeFor, resolveSetValues, resolveWeightKg, valuesToPatch } from './logs/prefill';
export type { SetValues } from './logs/prefill';
export {
  AUTO_FINISH_IDLE_MS,
  REMINDER_DELAY_MS,
  amrapReminderDelayMs,
  REOPEN_WINDOW_MS,
  autoFinish,
  autoFinishTime,
  canReopen,
  hasTypedData,
  completedSetCount,
  ADD_EXERCISE_LIMIT,
  addExerciseLine,
  addToSupersetLine,
  addedLabel,
  canAddLogExercise,
  isAddedExercise,
  isPlannedLog,
  withoutUntouchedAdded,
  logDurationS,
  logVolumeKg,
  openSetCount,
  shouldAutoFinish,
  untickedSets,
} from './logs/summary';
export type { UntickedRow } from './logs/summary';
export {
  ENDING_WITHIN_DAYS,
  LAST_WORKOUT_LOOKBACK_DAYS,
  doneSwapLogs,
  endingPrograms,
  isDealtWith,
  plannedWorkoutSwaps,
  swapLogIdsOnPlan,
  todayRows,
  weekProgress,
  workoutStatus,
  withDoneSwaps,
  workoutSwap,
} from './coach-home/home';
export type {
  HomeAssignment,
  HomeClient,
  HomeLog,
  ChosenSwap,
  DoneSwapLog,
  HomeSwap,
  HomeWorkout,
  SwapLogRow,
  TodayRow,
  WorkoutStatus,
} from './coach-home/home';
export {
  ATTENTION_ORDER,
  MISSED_LOOKBACK_DAYS,
  MISSED_RUN_LOOKBACK_DAYS,
  PLANNED_AHEAD_DAYS,
  QUIET_DAYS,
  attentionGroups,
  checkClient,
  checkClients,
  compareClientChecks,
  lastWorkoutLabel,
} from './coach-home/daily-check';
export type {
  AttentionGroup,
  AttentionKind,
  AttentionReason,
  CheckAssignment,
  ClientCheck,
  ClientSort,
  ClientStatus,
  DailyCheckInput,
} from './coach-home/daily-check';
export { SEARCH_MAX_RESULTS, foldForSearch, searchClients } from './coach-home/search';
export {
  COMPLETION_WINDOW_DAYS,
  compareDirectoryRows,
  directoryChip,
  directoryCounts,
  directoryRows,
  fourWeekCompletion,
  invitedLabel,
  invitedShortLabel,
  matchesDirectoryFilter,
} from './coach-home/client-directory';
export type {
  DirectoryChip,
  DirectoryClient,
  DirectoryFilter,
  DirectoryInput,
  DirectoryPlan,
  DirectoryRow,
  DirectorySort,
  DirectoryStatus,
  DirectoryWorkout,
} from './coach-home/client-directory';
export {
  INVITE_PLAN_FAR_ERROR,
  INVITE_PLAN_MAX_DAYS_AHEAD,
  INVITE_PLAN_MAX_WORKOUTS,
  INVITE_PLAN_PAST_ERROR,
  InvitePlan,
  invitePlanArgs,
  invitePlanError,
  joinedPlanDay,
} from './invites/plan';
export {
  LANDMARK_JOURNEY,
  LANDMARK_JOURNEY_SET2,
  STICKERS,
  collectionSize,
  isNewSticker,
  isStickerSet2,
  landmarkJourney,
  newStickersOn,
  stickerSet2On,
  stickerShown,
} from './awards/catalogue';
export {
  LIGHT_ANIMALS,
  NIGHT_HOUR,
  SEASONS,
  SEASON_DATES,
  firstsEarned,
  isLightAnimal,
  milestoneCount,
  milestoneSticker,
  nightSession,
  pickLightAnimal,
  prStickersCrossed,
  seasonalEarned,
  seasonsOn,
  thanksgivingDay,
  usedDropSet,
  usedSuperset,
} from './awards/set2';
export type { FirstFacts, SeasonHit } from './awards/set2';
export type { LadderTier, LegendRequirement, RareRequirement, StickerDef, StickerKind } from './awards/catalogue';
export { LEGENDS, NO_LEGEND_STATS, legendMet, legendProgress, legendStatsAt, luckHit, newLegends } from './awards/legends';
export type { LegendStats } from './awards/legends';
export {
  formatMultiple,
  instantMs,
  pluralAnimal,
  isQualifying,
  ladderHistoryBefore,
  normalizeInstant,
  pickLadderAnimal,
  seededRng,
} from './awards/ladder';
export type { LadderAward, LadderPick } from './awards/ladder';
export {
  CARD_REFERENCE_WEIGHT_KG,
  SEASON_NAMES,
  cardAnimalName,
  earnedParts,
  earnedSentence,
  cardReferenceKg,
  equivalenceParts,
  equivalenceText,
  multipleText,
  readingWeight,
  timesWording,
} from './awards/card-wording';
export type { CardTextPart, TimesWording } from './awards/card-wording';
export { bestE1rmLift, detectPrs, epley1rm, estimate1rm, heavierLift, logBests } from './awards/prs';
export type { PersonalRecord, PrKind } from './awards/prs';
export { journeyStep, liveStreak, localDay, streakWeek, streakWeeks, weekKey } from './awards/streak';
export { milestoneFor, newRareFinds } from './awards/rare';
export type { ClientStats } from './awards/rare';
export { DROP_CHANCE, DROP_CHANCE_BEFORE_ONE_STICKER, SHINY_CHANCE, rollDrop, rollShiny } from './awards/rolls';
export type { Rng } from './awards/rolls';
export { awardHasPrs, bestsNewestFirst, personalBestRows, RECENT_BESTS_SHOWN, streakLabel } from './awards/bests';
export type { NamedRecord, PersonalBestRow } from './awards/bests';
export { shortDate, strengthExercises, strengthSeries, strengthSeriesAll, zeroHelpAll } from './awards/strength-series';
export type { StrengthPoint, ZeroHelp } from './awards/strength-series';
export { awardPrEvents, liftsImprovedBetween, liftsImprovedListBetween, prsThisWeek, prsThisWeekByClient } from './awards/week-prs';
export type { PrEvent } from './awards/week-prs';
export { RECENT_PR_DAYS, RECENT_PR_LIMIT, awardRecords, recentPrAmount, recentPrs } from './awards/recent-prs';
export { awardBonusStickers, computeAward, oneStickerRule, planAward, revealCards } from './awards/award';
export type { AwardInput, AwardPlan, AwardResult, RevealCard } from './awards/award';
export { BONUS_PRIORITY, pickBonus } from './awards/bonus';
export type { Bonus, BonusKind, BonusPick, QueuedBonus } from './awards/bonus';
export {
  awardContext,
  awardedStickers,
  clientStatsAt,
  firstLogExercises,
  mergeRecords,
  replayRecords,
  safeTimeZone,
} from './awards/history';
export type { AwardContext } from './awards/history';
export { blockHeading, elapsedClock, exerciseProgressLabel, liveSetLine, liveStats, orderTrainingTabs, blockTickNote, tickNote, upNext, whereTheyAre } from './logs/live';
export type { LivePosition, LiveStats, UpNextItem } from './logs/live';
export { afterDone, blockRoundCount, blockSteps, currentStep, cursorStep, doneLabel, isBlockDone, isChoiceLocked, liveExercises, needsPick, nextOpenBlock, roundRestSeconds, supersetRoundSets } from './logs/flow';
export type { AfterDone, Step, StepKind } from './logs/flow';
export { addDropSet, dropButtonState, dropHint, dropPlan, lastTickedSetId, supersetDropHint, supersetDropState, workingGroups } from './logs/drops';
export type { DropBlocked, DropButtonState, DropPlan, SupersetDropChoice, SupersetDropState } from './logs/drops';
export { addLogRound, canRemoveLogSet, removalHasTicks, removeLogSets, restoreFits, restoreLogSets, roundRemoval, setRemoval } from './logs/set-removal';
export type { RemovedSets } from './logs/set-removal';
export { markedSets, undoMarked } from './logs/mark-all-undo';
export type { MarkedSet } from './logs/mark-all-undo';
export {
  COMMON_EXERCISES,
  EQUIPMENT_CHIPS,
  EXERCISE_ALIASES,
  EXERCISE_INDEX_COLUMNS,
  EXERCISE_OTHER_NAMES,
  MUSCLE_CHIPS,
  MUSCLE_CHIP_MUSCLES,
  buildExerciseIndex,
  equipmentChipOf,
  exerciseIndexRowFromDb,
  muscleChipsOf,
  normalizeSearchText,
  searchExercises,
} from './exercises/search';
export type {
  EquipmentChip,
  ExerciseIndex,
  ExerciseIndexDbRow,
  ExerciseIndexRow,
  MuscleChip,
  SearchBoosts,
  SearchFilters,
  SearchHit,
} from './exercises/search';
export { buildSmartIndex, formsOf, smartFilter, smartMatch } from './search/smart-search';
export type { SmartDoc, SmartHit, SmartIndex } from './search/smart-search';
export {
  BIO_MAX_LENGTH,
  BUSINESS_NAME_MAX_LENGTH,
  Bio,
  BusinessName,
  ProfileInput,
  characterCount,
} from './profile/schema';
export {
  ADULT_AGE,
  AdultDateOfBirth,
  BIRTH_YEAR_MIN,
  UNDER_18_MESSAGE,
  ageOn,
  birthDateFromParts,
  birthDateParts,
  checkBirthDate,
  formatBirthDate,
  isAdultOn,
} from './profile/birth-date';
export type { BirthDateParts, BirthDateResult } from './profile/birth-date';
export type { Message, OutboxItem } from './messages/types';
export { seenMessageId, unreadCount } from './messages/state';
export { dayLabel, messageYoutubeIds } from './messages/format';
export { mergeOutbox } from './messages/outbox';
export {
  DELETE_WINDOW_MS,
  EDIT_WINDOW_MS,
  MESSAGE_BODY_MAX,
  MESSAGE_REACTION_KEYS,
  applyMessageReaction,
  reconcileMessageReactions,
  canDeleteMessage,
  canEditMessage,
  editWindowLeftMs,
  editedLabel,
  messageReactionSummary,
  nextReactionOnTap,
} from './messages/actions';
export type { EditableMessage, MessageReactionRow } from './messages/actions';
export {
  DELETE_ASK_BUTTON,
  DELETE_ASK_TITLE,
  PHOTO_PREVIEW_LINE,
  canReactToMessage,
  deleteAskLine,
  deletedLine,
  editGoneLine,
  editSaveState,
  keptAsNewMessage,
  bodyTooLong,
  listPreviewLine,
  mergeFresh,
  messageMenuItems,
  phoneMessageMenu,
  reactionPill,
  reactionPillFace,
  reactorInitials,
  reportCardParts,
  whoReactedList,
} from './messages/chat-view';
export { catchUpHistory, earlierHistory, liveHistory, startHistory } from './messages/history';
export type { History } from './messages/history';
export { isBadReply, quoteFromRow, quoteLine, quoteOfMessage, quoteToShow, quoteWho, staleQuotes } from './messages/reply';
export type { QuoteChange, QuotedMessage, ReplyQuote, ReplyQuoteRow } from './messages/reply';
export {
  SEARCH_MIN_LETTERS,
  highlightParts,
  likePattern,
  mediaCountLabel,
  mediaPhotos,
  mediaSections,
  photoTimeLabel,
  resultCountLabel,
  resultDateLabel,
  searchSnippet,
  searchTerm,
  shownInSearch,
} from './messages/search';
export type { HighlightPart, MediaPhoto, MediaRow, MediaSection } from './messages/search';
export type { DeletedBy, EditSaveState, MenuItem, PhoneMenuItem, ReactedPerson, ReactionPillFace, ReactionPillModel, ReportCardParts } from './messages/chat-view';
export { FULL_MAX_EDGE, THUMB_MAX_EDGE, MAX_PHOTOS, fitWithin, photoPaths, thumbPathOf, isAlreadyUploaded, mergeById } from './messages/photos';
export type { PhotoExt } from './messages/photos';
export { photoDisplaySize, photoSourceFor } from './media/display';
export type { PhotoSize } from './media/display';
export {
  chooseSubstitute,
  clearSubstitute,
  isSubstituteLocked,
  liveExercise,
  otherSubstituteOptions,
  substituteChoices,
  substitutedFrom,
  chosenSubstituteNote,
  substituteCountLabel,
  substituteOptionLine,
  substituteStatus,
  substitutesIfTakenLine,
} from './logs/substitutes';
export { BUILT_IN_METRIC_KEYS, MAX_LB_DISPLAY_DRIFT_KG, METRICS, displayValue, formatMetric, fromDisplay, isInRange, parseWeightInput, toInputValue } from './body/metrics';
export type { BuiltInMetricKey, CustomMetricDef, MetricDef } from './body/metrics';
export { CHART_RANGES, CHART_RANGE_LABELS, changeSince, formatShortDate, measurementSeries } from './body/series';
export type { ChartRange, SeriesPoint } from './body/series';
export { SCAN_DUE_DAYS, isScanDue } from './body/due';
export { INBODY_STALE_DAYS, ROSTER_METRICS, ROSTER_SORTS, ROSTER_SORT_LABELS, formatScanNumber, inbodyRoster, rosterChange, rosterView } from './body/roster';
export type { ChangeTone, RosterClient, RosterMetric, RosterRow, RosterScan, RosterSort } from './body/roster';
export { DEFAULT_SCAN_FIELDS, customKey, inputsFor, parseScanForm, scanFieldChoice, scanFieldToggles, scanFields } from './body/scan-form';
export type { CustomMetric as ScanCustomMetric, ScanField, ScanParse } from './body/scan-form';
export { ageLabel, latestUpdates, trackedCount, trainingSummary } from './coach-home/client-overview';
export type { ClientUpdate, ClientUpdateKind, TrackedCount, TrainingSummary } from './coach-home/client-overview';
export {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_NAME_MAX_LENGTH,
  GOAL_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  countdownLabel,
  daysUntil,
  documentKind,
  formatFileSize,
  validateDocumentName,
  validateGoal,
  validateLimitations,
  validateNote,
} from './clients/records';
export type { TextCheck } from './clients/records';
export { OVERVIEW_METRICS, OVERVIEW_PERIODS, OVERVIEW_PERIOD_LABELS, PERIOD_DAYS, bodyOverview, formatMetricChange } from './body/overview';
export type { MetricOverview, OverviewMetric, OverviewPeriod, OverviewScan } from './body/overview';
export {
  COMMENT_BODY_MAX,
  CardPr,
  CardRequest,
  CommentInput,
  CommunityCard,
  MAX_POST_PHOTOS,
  POST_BODY_MAX,
  PostInput,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  REPORT_TARGETS,
  ReportInput,
  parseCard,
  parseCardRequest,
} from './community/schema';
export type { ReportReason, ReportTarget } from './community/schema';
export {
  COACH_RECIPES_TAB,
  COMMUNITY_RECIPES_TAB,
  SHARED_RECIPES_TAB,
  communityRecipeTag,
  RECIPE_SHARE_DAILY_CAP,
  communityRecipeByLine,
  communityRecipeProblem,
  communityRecipesOn,
  parseCommunityRecipe,
  recipeShareState,
  recipeSourceLine,
} from './community/recipes';
export type {
  CommunityRecipe,
  CommunityRecipeAction,
  CommunityRecipeProblem,
  LiveCommunityRecipe,
  RecipeShareState,
  StoppedCommunityRecipe,
} from './community/recipes';
export { cardRequestLabel, cardText, posterFirstName, prLine, workoutCardSentence } from './community/cards';
export type { CardText } from './community/cards';
export {
  canBlock,
  canDelete,
  canEditComment,
  canPin,
  canReport,
  checkCommentEdit,
  commentTimeLabel,
  initialsOf,
  memberName,
  postAge,
  sortFeed,
  withoutBlocked,
} from './community/feed';
export type { CommentEditCheck, FeedPostLike, Viewer } from './community/feed';
export {
  AVATAR_TINTS,
  CLAMP_LINES,
  MORE_LABEL,
  REPLIES_SHOWN,
  buildThreads,
  clampLines,
  countComments,
  mentionRuns,
  replyCountLabel,
  seeMoreRepliesLabel,
  tintIndex,
} from './community/threads';
export type { LaidOutLine, Thread, ThreadComment } from './community/threads';
export {
  coachFilterLabel,
  commentCountLabel,
  commentPreview,
  communitySubtitle,
  filterFeed,
  pinnedByLabel,
  reactionCountLabel,
  viewAllCommentsLabel,
} from './community/feed-view';
export type { FeedFilter } from './community/feed-view';
export {
  REACTIONS,
  applyReactionChange,
  groupedReactionText,
  invertReactionChange,
  isReactionKey,
  reactionButtonLabel,
  reactionTap,
  summarizeReactions,
  toggleReaction,
  topReactionsLine,
  whoReactedLabel,
} from './community/reactions';
export type { ReactionChange, ReactionInfo, ReactionKey, ReactionRow, ReactionSummary } from './community/reactions';
export { badgeLabel, groupNotifications, notificationText, unreadNotificationCount } from './community/notifications';
export type { NotificationItem, NotificationKind, NotificationRow } from './community/notifications';
export { NOTIFICATION_FILTERS, filterNotifications, notificationAction, notificationBadge, notificationWho, postTitle, sectionNotifications } from './community/notification-feed';
export type { NotificationFilter, NotificationSection, NotificationSectionKey } from './community/notification-feed';
export { firstYoutubeId, splitLinks } from './community/links';
export type { TextSegment } from './community/links';
export {
  COMMUNITY_BUCKET,
  COMMUNITY_PHOTO_MAX_EDGE,
  COMMUNITY_THUMB_MAX_EDGE,
  communityPhotoPaths,
  contentTypeFor,
  fitLongEdge,
} from './community/photos';
export type { CommunityPhotoExt } from './community/photos';
export {
  averageRpe,
  nextUp,
  pickProgramRun,
  programPosition,
  programStatCards,
  programTakeaways,
  programWeekOf,
  programWeeks,
  runEndDate,
  weekWeightText,
} from './progression/program-progress';
export type { Delta, DeltaTone, ExerciseSeries, ExerciseWeek, ProgramPosition, ProgramRun, ProgramWeeks, StatCard, Takeaway, WeekTotals } from './progression/program-progress';
export {
  CLIENT_HOLD_NOTE,
  dropSetWeightKg,
  exerciseRegion,
  heldHintForLogExercise,
  heldHintsForWorkout,
  nextSuggestion,
  prefillLastTime,
  prescriptionOfLogExercise,
  prescriptionOfWorkoutExercise,
  progressionHint,
  progressionHistoryFromRows,
  suggestionForLogExercise,
  suggestionsForLog,
  suggestionsForWorkout,
  withSuggestion,
} from './progression/progression';
export { evenAxis, pointNumbersFit, repsAxis, weightAxis } from './charts/axis';
export { placePointNumbers } from './charts/labels';
export type { ChartBox, ChartSpot } from './charts/labels';
export { REENTRY_GAP_DAYS, STALL_HINT, STALL_SESSIONS, reentrySuggestion, stallHint } from './progression/stall';
export type {
  BodyRegion,
  ExerciseHistory,
  PrescribedSet,
  Prescription,
  ProgressionHistory,
  ProgressionSession,
  ProgressionSet,
  Suggestion,
} from './progression/progression';
export {
  KCAL_PER_GRAM,
  MACRO_KEYS,
  MACRO_LIMITS,
  MACRO_NAMES,
  MACRO_SHORT,
  MEAL_NAME_MAX,
  MEAL_NAME_PRESETS,
  MEAL_NOTE_MAX,
  MEAL_PHOTO_BUCKET,
  dailyTotals,
  dayStrip,
  foodDayLabel,
  formatMacro,
  group as groupNumber,
  formatMealTime,
  hasAnyMacro,
  isEmptyMeal,
  hasAnyTarget,
  kcalCard,
  kcalFromMacros,
  kcalHint,
  macroProgress,
  mealMacroLine,
  mealPhotoPaths,
  mealProblems,
  mealReference,
  mealsByDay,
  parseMacroInput,
  LABEL_KEYS,
  LABEL_LIMITS,
  LABEL_NAMES,
  LABEL_UNITS,
  labelNaturalSugar,
  fitLabel,
  labelProblems,
  scaleLabel,
  scaleMacros,
  parseLabelInput,
  typedLabel,
  shortDayLabel,
  targetGap,
  todayFoodSummary,
  weekDays,
} from './food/food';
export type { LabelFields, LabelKey, DailyTotals, KcalCard, MacroKey, MacroProgress, MacroTargets, MealMacros, MealPhotoExt, StripDay } from './food/food';
export { dayInitial, heroLogLabel, heroMoreLinks, kcalLeftLine, mealFactsLine, planListTitle, planRowStatus, planTotalsLine, compactStripTitle, slotGroupHead, stripTitle, weeksBackOf } from './food/food-tab';
export type { PlanRowKind } from './food/food-tab';
export { MEAL_TYPES, USUAL_MEAL_MINUTES, macroSumHint, mealTitle, mealTypeForMinutes, mealTypeForTime, mealTypeOf, mealTypeTag, storedMealType } from './food/meal-type';
export type { MealType } from './food/meal-type';
export {
  FIT_TOLERANCE,
  MEAL_PLAN_LIMITS,
  MEAL_PLAN_SLOTS,
  MEAL_PLAN_TEXT,
  SLOT_STATE_LABELS,
  closerRecipe,
  countedItems,
  cycleWeekOf,
  dayFit,
  dayPickFit,
  emptyPlanDay,
  fitCheck,
  fitChip,
  macroFit,
  nextPlannedLine,
  pickFit,
  planAdherence,
  planDay,
  planDayTotals,
  planSlotTotals,
  planWeekDates,
  plannedVsEaten,
  sumMacros,
  swapCompareChip,
  validateMealPlan,
} from './food/meal-plan';
export type {
  Adherence,
  DayComparison,
  EatenMeal,
  Fit,
  FitChip,
  MacroFit,
  MealPlanDraft,
  PlanAssignment,
  PlanDay,
  PlanItem,
  PlanMacros,
  PlanOverride,
  MealPlanSlot,
  PlanSlotDay,
  MealPlanValidation,
  PlanVersion,
  SlotComparison,
  PlanSlotState,
  ValidateOptions,
} from './food/meal-plan';
export { mealGroups } from './food/meal-groups';
export type { GroupableMeal, MealGroup } from './food/meal-groups';
export {
  COACH_MEAL_CHIPS,
  filterCoachMeals,
  frequentMeals,
  mealSearchItems,
  mealSearchMeta,
  mostLoggedFirst, recentAndFrequentMeals,
  searchMeals,
} from './food/meal-search';
export type { CoachMeal, CoachMealChip, CoachMealPhoto, HistoryMeal, MealSearchItem } from './food/meal-search';
export { MEAL_ITEMS_MAX, amountLabel, contentsLine, mealsYouLogged, pickedTotal, recentDayLabel, recentFrequentFoods, scaleLoggedItem, servingCount, usualAmount } from './food/recent-foods';
export { MEALS_ASKED_MAX, mealAmounts, mealSizes, readLoggedAmounts, servingsOf } from './food/meal-once';
export type { LoggedAmount, MealAmount, MealSize, ServingCount } from './food/meal-once';
export { hiddenFrom, hiddenIn, hiddenKey, laterOf, mealSignature } from './food/hidden-items';
export type { HiddenItem, HiddenKind } from './food/hidden-items';
export { versionToLog } from './food/newest-version';
export type { StoredVersion } from './food/newest-version';
export type { CoreMacros, FoodAmount, LoggedItem, LoggedMealCard, RecentFood } from './food/recent-foods';
export {
  COACH_MEAL_LIMITS,
  COACH_MEAL_PHOTO_BUCKET,
  chipMacroLine,
  coachMealPhotoPaths,
  coachMealProblems,
  compactMacroLine,
} from './food/coach-meals';
export {
  DAY_FLOOR_KCAL,
  DAY_KIND_LABELS,
  HIGHER_DAY_WARN_SHARE,
  MANUAL_HIGH_DAYS_LAST_OFFSET,
  MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD,
  WEEK_PATTERNS,
  WEEK_PATTERN_LABELS,
  WEEK_PLAN_MAX_GRAMS,
  ZIGZAG_MAX_HIGH_DAYS,
  dayKindOf,
  dayTargets,
  gramsKcal,
  manualHighDatesIssue,
  manualHighWeekdays,
  normalizeHighDays,
  resolveWeekPlan,
  scheduledHighDays,
  trainingDaySet,
  validateWeekPlan,
  weekPlanInputsOk,
  weekTargets,
  zigzagSplit,
} from './food/week-plan';
export type {
  DayKind,
  DayTarget,
  FixOption,
  HighDaysFrom,
  IsoWeekday,
  LinearPlan,
  ManualHighDatesIssue,
  PlanIssue,
  PlanIssueCode,
  PlanValidation,
  PlanWarning,
  PlanWarningCode,
  TrainingRestPlan,
  WeekDayTarget,
  WeekPattern,
  WeekPlan,
  WeekTargets,
  ZigzagPlan,
} from './food/week-plan';
export {
  BANNED_WORDS,
  FEEDBACK_KEYS,
  HINT_MIN_LOGGED_DAYS,
  UNDER_PLAN_MIN_LOGGED_DAYS,
  WORDING_BODY_MAX,
  WORDING_TITLE_MAX,
  cleanWording,
  trimLine,
  validateLine,
  validateWording,
  ON_TRACK_KCAL,
  ON_TRACK_SHARE,
  WORDING_B,
  allFeedbackTexts,
  classifyDay,
  findBannedWord,
  onTrackWindow,
  selectFeedback,
} from './food/day-feedback';
export type { DayReading, DayStatus, Feedback, FeedbackDay, FeedbackKey, FeedbackKind, FeedbackOptions, FeedbackText, FeedbackWording, WordingIssue } from './food/day-feedback';
export { WEEK_METRICS, mealShares, topFoods, weekRecap } from './food/your-week';
export type { MealShare, RecapMeal, TopFood, WeekMetric, WeekRecap } from './food/your-week';
export { DAY_STATUS_LABELS, HIGH_DAY_TEXT, WEEK_PLAN_DB_COLUMNS, clientFloorKcal, dayTargetView, kcalByDay, planOn, tempGoalLowestKcal, weekPlanRecordOf, weekView } from './food/week-view';
export { TEMP_GOAL_DB_COLUMNS, TEMP_GOAL_LABEL_MAX, TEMP_GOAL_MAX_DAYS, stretchTag, tempGoalOf, tempGoalOn } from './food/temp-goal';
export type { TempGoal, TempGoalDbRow } from './food/temp-goal';
export type { DayTargetView, WeekPlanDbRow, WeekPlanRecord, WeekRow, WeekRowStatus, WeekView } from './food/week-view';
export { currentProgramLabel, thisWeekSummary, weekSentence } from './progress/week';
export type { ProgramAssignmentLite, WeekCounts, WeekSummary } from './progress/week';
export { CONSISTENCY_WEEKS, consistencyTile, consistencyWeeks, monthCalendar, plannedDoneCount, plannedDonePercent } from './progress/consistency';
export type { CalendarDay, ConsistencyWeek, WeekState } from './progress/consistency';
export {
  MOST_TRAINED_DAYS,
  STRENGTH_RANGES,
  STRENGTH_RANGE_LABELS,
  bestsList,
  bestsTile,
  exerciseSessions,
  mostTrained,
  pointsInRange,
  rangeWindow,
  sessionRows,
  strengthHeadline,
  strengthPickerSections,
  strengthTile,
} from './progress/strength';
export type { PickerItem, PickerSection, StrengthExerciseLite, StrengthRange, StrengthSession } from './progress/strength';
export {
  E1RM_MAX_REPS,
  bestE1rmOf,
  belowBest,
  bestOf,
  bestWord,
  heaviestChange,
  heaviestChart,
  heaviestSentence,
  heaviestSessionRows,
  heaviestSessions,
  heaviestTile,
  loadStyleOf,
  loadText,
  sessionsSince,
  setText,
  strengthExerciseRows,
  strengthRowsByHeaviest,
  strengthLabels,
  strengthNotes,
  strengthStats,
} from './progress/heaviest';
export type {
  HeaviestChange,
  HeaviestChartPoint,
  HeaviestSession,
  LiftSet,
  LoadStyle,
  SessionRowView,
  StrengthExerciseRow,
  StrengthStats,
} from './progress/heaviest';
export { CHART_MANY_SESSIONS, CHART_MAX_MONTHS, CHART_MAX_WEEKS, bestPerGroup, strengthChartView, strengthGrouping } from './progress/strength-chart';
export type { StrengthChartDot, StrengthChartView, StrengthGrouping } from './progress/strength-chart';
export { metricAxisNumber, metricChartView, metricDayNote } from './progress/metric-chart';
export type { MetricChartDot, MetricChartGrouping, MetricChartView, MetricReading } from './progress/metric-chart';
export { compareWithLast, sessionBestRows } from './progress/session-best';
export type { SessionBestRow, SessionCompare } from './progress/session-best';
export { SUMMARY_RULES, bestText, exerciseTallies, metricOf, metricValue, overallChange, previousComparableLog, progressRecap, recapBadge, totalOf, totalText, weightRecords } from './progress/recap';
export type { ExerciseTally, ProgressRecap, RecapBadge, RecapRules, RecapExercise, RecapMetric, RecapHistory, RecapOverall, RecapTone, RecapTotal } from './progress/recap';
export { ANIMAL_MIN_WORKOUTS, HIPPO, barStages, goalLine, goalProgress, hipposLifted, parseRecapGoal, parseYearRecap, recapOfferDue, recapStages, recapSummary, recapTrailCard, recapWords, recapYearOn, stepGoal, suggestedGoal, trailAnimal, yearRecap } from './progress/year-recap';
export type { RecapJump, RecapStage, RecapSticker, RecapTrailCard, RecapWords, TrailAnimal, TrailAnimalKey, YearRecap, YearRecapInput } from './progress/year-recap';
export { WEIGHT_TREND_HALF_LIFE_DAYS, bodyTile, smoothedTrend, weightTrendInRange, weightTrendSummary } from './progress/body';
export { FOOD_PERIOD_LABELS, foodPeriodDays, foodPeriodSummary, foodTile } from './progress/food';
export type { FoodMacroRow, FoodMealLite, FoodPeriod, FoodPeriodSummary, ProteinDayState } from './progress/food';
export { lifetimeAnimalLine, zooTile } from './progress/zoo';
export {
  AWARD_SETTLE_MS,
  UPDATING,
  awaitingAward,
  awaitingLogIds,
  bestsRow,
  consistencyRow,
  progressFacts,
  progressHeadline,
  streakFrom,
  streakWords,
  weekWords,
  zooRow,
} from './progress/facts';
export type { FinishedLite, HubRow, ProgressFacts, ProgressFactsInput, StickerLite, StoredStreak } from './progress/facts';
export * from './nutrition/recipe-categories';
export * from './nutrition/food-notes';
export * from './analytics/index';
export * from './push/index';
export * from './admin/index';
export { PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL, supportMailto } from './support/support-mailto';
export type { SupportSurface } from './support/support-mailto';
export { updateStatus } from './app-update/update-status';
export type { UpdateConfig, UpdateStatus } from './app-update/update-status';
export {
  CM_PER_INCH,
  METRIC_CATALOGUE,
  METRIC_ENTERED_BY,
  METRIC_KEYS,
  MANUAL_METRIC_KEYS,
  APPLE_HEALTH_ONLY_KEYS,
  isAppleHealthOnlyKey,
  METRIC_SOURCES,
  METRIC_SOURCE_LABELS,
  DEVICE_METRIC_SOURCES,
  isDeviceMetricSource,
  formatMetricDelta,
  formatMetricValue,
  isMetricInRange,
  isMetricKey,
  isMetricSource,
  lengthUnitFor,
  metricAllowsSource,
  metricFromDisplay,
  metricInputValue,
  metricToDisplay,
  metricUnit,
  parseMetricInput,
  customMetricDefinition,
  customMetricKey,
  isCustomMetricKey,
  isMetricTileKey,
  metricDefinition,
  metricWordFor,
  metricLimitText,
  validateCustomMetric,
  validateCustomMetricName,
  isCustomMetricKind,
  CUSTOM_METRIC_KINDS,
  CUSTOM_METRIC_KIND_LABELS,
  DAILY_TOTAL_KEYS,
  formatMetricCompact,
  isDailyTotalKey,
} from './metrics/catalogue';
export type {
  AnyMetricDefinition,
  AnyMetricKind,
  CustomMetricInput,
  CustomMetricKey,
  CustomMetricKind,
  CustomMetricRecord,
  LengthUnit,
  MetricDefinition,
  MetricEnteredBy,
  MetricKey,
  MetricKind,
  MetricRef,
  MetricSource,
  DeviceMetricSource,
  MetricTileKey,
  ParsedMetricInput,
} from './metrics/catalogue';
export { clientCustomTiles, metricLayoutOf, metricLayoutShowingForAll, moveMetricTile, resolveMetricLayout, setMetricTileShown, shownMetricTiles } from './metrics/layout';
export { clientMetricItems, clientPrefsOf, moveClientMetric, moveClientMetricTo, requirableMetrics, setClientMetricShown, shownClientMetrics, toClientMetricPrefs, toggleRequired, withoutClientMetric } from './metrics/client-prefs';
export type { ClientMetricItem, ClientMetricPrefs } from './metrics/client-prefs';
export { METRIC_GROUP_IDS, METRIC_GROUP_LABELS, METRIC_GROUP_TITLES, customMetricGroups, groupMetrics, isMetricGroupId, metricGroupOf, toMetricGroupId } from './metrics/groups';
export type { ChosenMetricGroups, MetricGroup, MetricGroupId } from './metrics/groups';
export { CLIENT_METRIC_RANGES, canShowForAllClients, customMetricsForClient, metricScopeChip, validateClientMetric } from './metrics/scope';
export {
  coachNotificationLine,
  EXTRA_WORKOUT_DAY,
  extraWorkoutDayHref,
  extraWorkoutDayLine,
  handBackRequestHref,
  handBackRequestLine,
  HAND_BACK_REQUEST,
  BELL_KINDS,
  FOOD_NOTES_CHANGED,
  FOOD_NOTES_SENT,
  foodNotesHref,
  foodNotesLine,
  HIGH_DAY_MISSED,
  HIGH_DAY_MOVED,
  highDayHref,
  highDayMissedLine,
  highDayMovedLine,
  notificationWhen,
  MEAL_PLAN_SWAPPED,
  mealPlanSwappedHref,
  mealPlanSwappedLine,
  WORKOUT_SWAPPED,
  workoutSwappedHref,
  workoutSwappedLine,
} from './metrics/notifications';
export type { CoachNotificationKind } from './metrics/notifications';
export type { MetricLayout, MetricLayoutSource, MetricTile } from './metrics/layout';
export {
  METRIC_RANGES,
  METRIC_RANGE_LABELS,
  canDeleteMetricEntry,
  canEditMetricEntry,
  metricChartEntries,
  metricDailyEntries,
  metricRangeWindow,
  metricSummary,
  metricsSummary,
  toMetricEntries,
  toMetricEntry,
  toMetricTileEntries,
} from './metrics/summary';
export type { MetricEntry, MetricEntryRow, MetricOrigin, MetricRange, MetricSummary } from './metrics/summary';
export { readAllPages } from './metrics/pages';
export { metricDayText, metricEntryMeta, metricEntryWho, metricValueParts } from './metrics/card';
export { clientCopyName, libraryNameKey, libraryNameTaken, loggedCopyName } from './workouts/library-name';
export { compactExerciseName, exerciseNameKey, findNearDuplicate, sameExerciseName } from './exercises/near-duplicate';

// Movement assessments (Limitations & injuries tab).
export * from './assessment/index';

// Body map: the muscle-group catalogue, the figure's drawing, and client flags (pains, injuries, limitations).
export * from './anatomy/index';
export * from './anatomy/exercise-muscles';
export type { BalanceHint } from './workouts/balance';
export { DEFAULT_SET_BAND, weeklySets } from './volume/weekly-sets';
export type { SetBand, SetEntry, WeeklySetLevel, WeeklySets } from './volume/weekly-sets';
export * from './workouts/program-analytics';

// Coach-assigned tasks (boards TK1–TK4): occurrences, due / overdue, the order and the labels.
export * from './tasks/index';

// Questionnaires (boards QN1–QN8): the form document, the ready-made interview, answers, flags and builder edits.
export * from './forms/index';
export {
  EMAIL_LAYOUT_END,
  EMAIL_LAYOUT_START,
  EMAIL_LOGO_HEIGHT,
  EMAIL_LOGO_PATH,
  EMAIL_LOGO_URL,
  EMAIL_LOGO_WIDTH,
  EMAIL_SITE_URL,
  EMAIL_HEADER_LOGO_HEIGHT,
  EMAIL_HEADER_LOGO_PATH,
  EMAIL_HEADER_LOGO_URL,
  EMAIL_HEADER_LOGO_WIDTH,
  emailButton,
  emailLayout,
} from './email/brand';
export * from './auth/session-cookies';
export * from './auth/csp';
export * from './auth/auth-unreachable';

// Supabase API keys: publishable/secret keys with the legacy anon/service_role keys as fallback (docs/runbooks/supabase-api-keys.md).
export { namedSupabaseKey, publicSupabaseKey, secretSupabaseKey, supabaseKeyKind } from './supabase-keys';
export type { SupabaseKeyKind } from './supabase-keys';
export {
  GYM_PLANS,
  PRICE_TIERS,
  TRIAL_CLIENT_LIMIT,
  TRIAL_DAYS,
  YEARLY_MONTHS,
  formatPrice,
  tierForClients,
} from './billing/price-book';
export type { BillingMarket, GymPlan, PriceTier, TierCode } from './billing/price-book';
export { isDisposableEmail } from './billing/disposable-domains';
export { trialState } from './billing/trial';
export type { BillingStatus, TrialState } from './billing/trial';
export {
  renderSignupCodeEmail,
  renderSignupNoticeEmail,
  renderTrialEndedEmail,
  renderTrialEndingEmail,
  renderWelcomeEmail,
} from './email/billing-emails';
export type { RenderedEmail, SignupNoticeReason } from './email/billing-emails';
export {
  BILLING_REFUSALS,
  CHOOSE_ACTIVE_HREF,
  CLIENT_PAUSED_MESSAGE,
  SUBSCRIPTION_HREF,
  TRIAL_BANNER_DAYS,
  billingBanner,
  billingRefusal,
  clientLimitMessage,
  limitFromDetail,
  parseBillingState,
  seatsLeft,
} from './billing/limits';
export { nextRenewal, renewalSentence, type RenewalConsentWords } from './billing/consent';
export type { BillingBanner, BillingRefusal, BillingState, EndedPlan, OwnerPayments, PlanInterval } from './billing/limits';
export {
  addLoggerDrop,
  addedWeightBox,
  advanceAfterTick,
  bodyweightDropPlan,
  fillAddedWeights,
  fillFromPast,
  formatBodyweightLoad,
  formatBodyweightSet,
  hasAddedWeight,
  isBodyweightLoad,
  loggerDropButton,
  loggerNextLabel,
  loggerRowCanDrop,
  loggerSetValues,
  loggerStops,
  nextStop,
  openingStop,
  exerciseStop,
  pastSummary,
  prevStop,
  sameStop,
  settleStop,
  sideCard,
  skipSupersetStop,
  supersetNextStep,
  sideCards,
  jumpStop,
  exerciseSetProgress,
  stopKey,
  moveName,
  stopName,
  stopPosition,
  stopRounds,
  stopSetIds,
  stopCurrentSetIds,
  stopDropBase,
  stopSetIndexes,
  tickedSetStop,
  topSetTrend,
  workoutSetProgress,
} from './logs/logger-v2';
export { countsTowardVolume, setLiftedKg } from './logs/volume';
export type { PastRow, PastSummary, SideCard, Stop } from './logs/logger-v2';
export {
  BODY_FAT_BANDS,
  BODY_FAT_BANDS_SOURCE,
  BODY_FAT_LIMITS,
  SKINFOLD_METHODS,
  SKINFOLD_METHOD_KEYS,
  SKINFOLD_SITES,
  bodyDensity,
  bodyFatBand,
  estimateBodyFat,
  siriBodyFat,
  skinfoldSites,
} from './calculators/body-fat';
export type { BodyFatInput, BodyFatResult, Sex, SkinfoldMethod, SkinfoldSite } from './calculators/body-fat';
export { VO2_CATEGORIES, VO2_CATEGORIES_SOURCE, VO2_LIMITS, estimateVo2Max, rockportVo2Max, vo2AgeBand, vo2Category, walkMinutes } from './calculators/vo2-max';
export type { RockportInput, Vo2Category, Vo2Result } from './calculators/vo2-max';
export { checkNumber, lbRange, parseDecimal, typedNumberText, weightInKg } from './calculators/input';
export type { NumberCheck } from './calculators/input';
export {
  ACTIVITY_KEYS,
  ACTIVITY_LEVELS,
  BMR_METHOD_NAMES,
  CALC_LIMITS,
  CM_PER_IN,
  GOAL_DIRECTIONS,
  GOAL_RATE_MAX_LB,
  GOAL_RATE_STEP_LB,
  KCAL_PER_LB,
  MACRO_GRAM_KEYS,
  MACRO_PRESETS,
  MIN_KCAL,
  activityFactor,
  adjustPercent,
  calculateMacros,
  calorieAdjustment,
  clientGoalProblems,
  cmToFeetInches,
  feetInchesToCm,
  goalChangeSummary,
  goalRateOptions,
  goalWarnings,
  gramsFromPercents,
  katchMcArdle,
  kcalFromGrams,
  leanMassKg,
  macroRanges,
  mifflinStJeor,
  percentsFromGrams,
  pickBmrMethod,
  ratePercentOfWeight,
  recommendedMinimum,
  minimumSuggestion,
  suggestedRateLb,
  suggestionNotes,
  roundCalories,
  safeRateLb,
  SAFE_GAIN_PCT_PER_WEEK,
  setGoalCalories,
  typeIntoGoal,
  typedGoal,
  setMacroGrams,
  setMacroPercent,
  snapRate,
  tdee,
} from './nutrition/macro-calculator';
export type {
  ActivityLevel,
  BmrMethod,
  GoalDirection,
  GoalField,
  GoalTyping,
  GoalWarning,
  SuggestionNote,
  MacroCalcInput,
  MacroCalcResult,
  MacroGramKey,
  MacroGrams,
  MacroPercents,
  MacroPreset,
  NutritionGoal,
} from './nutrition/macro-calculator';
export {
  DEFAULT_PROFILE_CARD,
  PROFILE_CARD_BIO_MAX,
  PROFILE_CARD_COLUMNS,
  PROFILE_CARD_SHELF_MAX,
  PROFILE_CARD_SWITCHES,
  SHELF_FULL_MESSAGE,
  STREAK_CAPTION,
  bioProblem,
  cleanBio,
  earnedShelf,
  isBareCard,
  memberSinceLabel,
  parseProfileCard,
  settingsFromRow,
  settingsToRow,
  shelfPickedLabel,
  stickersCaption,
  stickersDiscoveredLabel,
  cardStreakLabel,
  toggleShelf,
  workoutsCaption,
} from './community/profile-card';
export type { ProfileCardSettings, ProfileCardSwitch, ProfileCardView } from './community/profile-card';
export { SLEEP_NIGHT_OVER_HOUR, TYPICAL_NEEDS_DOB, TYPICAL_RANGE_KEYS, hasTypicalRange, metricTrendLine, typicalRange, typicalRangeLines } from './metrics/meaning';
export type { TypicalRange, TypicalRangeKey, TypicalSex } from './metrics/meaning';
export { PROFILE_SEXES, PROFILE_SEX_LABELS, isProfileSex, profileSexRowValue, typicalSexOf } from './profile/sex';
export type { ProfileSex } from './profile/sex';
export * from './coaching-plans/index';
export {
  CORE_KEYS,
  DEFAULT_MEALS,
  FOOD_SOURCES,
  GRAMS_PER_LB,
  GRAMS_PER_OZ,
  HOUSEHOLD_UNITS,
  MAX_RECIPE_INGREDIENTS,
  MAX_SERVING_OPTIONS,
  MICRONUTRIENTS,
  coreOf,
  suggestedMealForDate,
  suggestedMealForMinutes,
  emptyNutrients,
  fromGrams,
  gramsForServing,
  microRows,
  microText,
  microValue,
  nutrientsForServings,
  recipeServingGrams,
  recipeSnapshot,
  recipeTotals,
  scaleNutrients,
  hasOwnServing,
  packetServing,
  parsePacketGrams,
  servingChoices,
  servingLabelGrams,
  sortByRecency,
  toGrams,
} from './nutrition/food-nutrients';
export type {
  CoreNutrients,
  DefaultMeal,
  FoodSnapshot,
  FoodSource,
  HouseholdUnit,
  MicronutrientKey,
  Nutrients,
  RecipeIngredient,
  RecipeTotals,
  ServingOption,
} from './nutrition/food-nutrients';
export {
  RECIPE_LIMITS,
  RECIPE_PHOTO_BUCKET,
  emptyRecipeForm,
  filterShareClients,
  firstRecipeProblem,
  idsToShare,
  ingredientGrams,
  minutesLine,
  parseCookedWeight,
  parseMinutes,
  parseYield,
  recipeTimesLine,
  recipeTotalTimeLine,
  pickableClients,
  pickedLabel,
  recipeDraftTotals,
  recipeFieldProblems,
  recipeFormProblems,
  recipeMetaLine,
  recipeSharedLabel,
  recipeWholeLine,
  saveRecipeArgs,
  selectAllShown,
  shareButtonLabel,
  togglePicked,
} from './nutrition/recipe-form';
export {
  MAX_SHARE_ITEMS,
  bulkShareClients,
  chosenLabel,
  clientsLosingAccess,
  libraryCountLabel,
  libraryKey,
  libraryList,
  libraryNumbersLine,
  shareRecipesLabel,
  shareRecipesTitle,
  shareRequest,
  shareSheetButtonLabel,
  stopSeeingTitle,
  toggleChosen,
} from './nutrition/recipe-library';
export type { LibraryItem, LibraryKind } from './nutrition/recipe-library';
export { assignedList, clientShareTime, clientShareTimes, coachTabList } from './nutrition/client-recipes';
export type { ClientEntry } from './nutrition/client-recipes';
export { RECIPE_PHOTO_MAX_BYTES, RECIPE_PHOTO_STEPS, RecipePhotoTooBigError, fitPhotoUnder } from './nutrition/recipe-photo';
export type { PhotoStep } from './nutrition/recipe-photo';
export { RECIPE_SEARCH_MAX_OFFSET, RECIPE_SEARCH_PAGE, foodNameParts, ingredientKcal, ingredientsKcal, lineForHit, newUsdaHits, parseRecipeFoodNames, parseRecipeFoodRows, recipeHitFromUsda, unitText } from './nutrition/recipe-food-search';
export type { RecipeFoodGroup, RecipeFoodHit, RecipeFoodName } from './nutrition/recipe-food-search';
export type { RecipeFields, RecipeForm, RecipeFormIngredient, RecipeLine, RecipePhoto, RecipeProblem, RecipeStep, RecipeAudience, ShareClient } from './nutrition/recipe-form';
export {
  AMOUNT_MAX,
  AMOUNT_STEP,
  amountText,
  calorieWarning,
  customFoodPayload,
  defaultServing,
  emptyCustomFoodForm,
  fromPer100,
  naturalSugar,
  parsePerAmount,
  perValueText,
  foodErrorMessage,
  foodRemoveErrorMessage,
  foodLoadErrorMessage,
  foodFromVersionRow,
  isDefaultMeal,
  isUuid,
  parseAmount,
  parseNutrient,
  parseOpenedFood,
  parseSearchHits,
  pickTargetMeal,
  servingDisplay,
  servingLabelFor,
  startingAmount,
  stepAmount,
  toPer100,
  toPer100Saved,
} from './nutrition/food-client';
export { AMOUNT_MAX_GRAMS, ITEM_KCAL_MAX, itemTooLarge, amountStepFor, defaultAmountFor, gramsPerServingOf, moreExceedsCap, parseFoodAmount, stepAmountFor } from './nutrition/amount';
export type { CustomFoodField, CustomFoodForm, CustomFoodPayloadResult, FoodHit, FoodVersionRow, LoggableFood, MealRef, PerUnit } from './nutrition/food-client';
export { AMOUNT_EMPTY, AMOUNT_TOO_SMALL, SAVE_NEEDS_NAME, SAVE_NEEDS_NUMBERS, mealFoodPayload, saveFoodCheck, type SaveFoodCheck } from './nutrition/create-meal-food';
export {
  BARCODE_PATTERN,
  barcodeLookupChain,
  canEditCustomFood,
  cleanBarcode,
  customFoodFormFrom,
  customFoodLabel,
  isValidBarcode,
  pickWorkspaceBarcodeFood,
} from './nutrition/barcode-foods';
export type { BarcodeFoodRow } from './nutrition/barcode-foods';
export { certainZeros, partsOfZero } from './nutrition/certain-zeros';
export { numbersFor, numbersHeading, pieceCheckLine, switchFoodMode } from './nutrition/piece-food';
export { pieceWord } from './nutrition/piece-word';
export type { FoodMode, PieceChoice } from './nutrition/piece-word';
export { FOOD_SPELLING_ALIASES, foodNorm, foodTokens } from './food/food-norm';
export { REGION_BOOST, SOURCE_WEIGHTS, cleanRegions, foodSearchScore, rankFoodsByRegion } from './food/region-rank';
export type { RankableFood } from './food/region-rank';
export type { CreditPart } from './food/ref-food';
export {
  FOOD_REGIONS,
  MAX_FOOD_REGIONS,
  SOVAFIT_ESTIMATE_CREDIT,
  SOVAFIT_COFID_CREDIT,
  COFID_DISH_SLUGS,
  OGL_V3_URL,
  creditParts,
  TACO_CREDIT,
  dropUsdaDuplicates,
  foodRegionsLabel,
  orderRefFoods,
  parseRefRows,
  withLabelNumbers,
  refAttribution,
  regionServingHint,
  suggestFoodRegion,
  toggleFoodRegion,
} from './food/ref-food';
export type { RefFood, RefFoodRow } from './food/ref-food';
export { dropShownDuplicates, foodSourceLine, nameMatchScore, rankSearchResults, searchRowKeys, titleCaseIfShouting } from './food/search-rank';
export {
  REGION_HOUSEHOLD_UNITS,
  formatMeasure,
  formatMeasureQty,
  householdServing,
  householdUnitLabel,
  householdUnitsFor,
  measureGrams,
} from './food/household-units';
export type { FoodRegionCode, RegionHouseholdUnit } from './food/household-units';

// A1/I1 insight rules, check-in schedule, wording catalogue and feel mapping (pure).
export { feelFromScore, feelScore, feelScoreFromNotes } from './insights/feel';
export type { FeelScore } from './insights/feel';
export { CHECKIN_EVERY_WEEKS, isValidCheckinSchedule, nextCheckinRun, zonedWallTimeToInstant } from './insights/checkin';
export type { CheckinSchedule } from './insights/checkin';
export {
  COMPARABLE_VOLUME_SHARE,
  MIN_USUAL_RUNS,
  adherenceDays,
  comparableSessions,
  feelWentUp,
  harderAtSameLoad,
  intakeVsTarget,
  loggingGap,
  lowerOutputLowerIntake,
  missedWeekday,
  proteinUnderTarget,
  sleepShift,
  trainingRestSuggestion,
  weeklyBaseline,
  weightTrend,
} from './insights/rules';
export type {
  BaselineResult,
  DayAgainst,
  Eaten,
  HarderResult,
  LoggingGapResult,
  LowIntakeResult,
  MissedWeekdayResult,
  PatternSuggestion,
  ProteinResult,
  ScheduledDay,
  Session,
  SleepNight,
  SleepShiftResult,
  Sufficiency,
  WeekLoad,
  WeighIn,
  WeightTrendResult,
} from './insights/rules';
export {
  CAUSAL_PHRASES,
  CLIENT_FORBIDDEN_TOPICS,
  CLIENT_TEXT,
  COACH_TEXT,
  INSIGHT_BANNED_WORDS,
  RULE_AUDIENCE,
  RULE_IDS,
  fillText,
  findCausalPhrase,
  findClientForbiddenTopic,
  findInsightBannedWord,
  mayReachClient,
  textProblems,
} from './insights/wording';
export type { Audience, AutomationText, RuleId } from './insights/wording';
export { AUTOMATION_CATALOGUE, automationEntry } from './insights/automation-catalogue';
export type {
  AutomationEntry,
  AutomationGroup,
  AutomationParam,
  AutomationStatus,
  AutomationVariant,
} from './insights/automation-catalogue';
export { weeklyDraftMessage, weeklySummary } from './insights/weekly';
export type { DraftDay, WeeklyDraftInput, WeeklySummary } from './insights/weekly';
export { applyBillingIntent } from './billing/transitions';
export type { BillingFlag, BillingIntent, BillingSnapshot, TransitionResult } from './billing/transitions';
export { PAID_PLAN_BLOCKED_COUNTRIES, canBuyPaidPlan } from './billing/paid-countries';
export { cancelledMoney, cancelOutcome, chargeTiming, refundVerdict } from './billing/late-charges';
export type {
  BillingPaymentFacts,
  CancelledMoney,
  CancelOutcome,
  ChargeTiming,
  ChargeTimingInput,
  RefundMark,
  RefundVerdict,
  RefundVerdictInput,
} from './billing/late-charges';
export { GST_PERCENT, REFUND_WINDOW_DAYS, financialYear, gstSplit, invoiceNumber, proRataRefund } from './billing/tax';
export type { GstSplit, IntervalCode, PlaceOfSupply } from './billing/tax';
export { razorpayEventIntent } from './billing/events';
export type { EventIntent, EventIntentKind } from './billing/events';
export {
  COUNTED_TRACKING_TYPES,
  MAX_ENTRY_DISTANCE_M,
  DUPLICATE_MIN_OVERLAP,
  countsTowardEndurance,
  tierThresholdInUnit,
  validDistanceM,
  DUPLICATE_DISTANCE_TOLERANCE,
  DUPLICATE_START_WINDOW_MS,
  ENDURANCE_TIERS,
  cumulativeDistanceM,
  dedupeDistanceEntries,
  enduranceProgress,
  isAppleHealthDuplicate,
  remainingInUnit,
} from './endurance/endurance';
export type { DistanceEntry, EnduranceProgress, EnduranceTier } from './endurance/endurance';

export {
  BROADCAST_MAX_RECIPIENTS,
  GROUP_MAX_CLIENTS,
  GROUP_MAX_PHOTOS,
  GROUP_NAME_MAX,
  GROUP_PHOTO_MAX_BYTES,
  broadcastAudienceProblem,
  broadcastSummary,
  groupIconPaths,
  groupMemberLine,
  groupSenderLabel,
  groupNameProblem,
  groupPhotoPaths,
  groupRefusal,
  isMuted,
  muteUntil,
  sortGroups,
  unreadGroupTotal,
  type MuteChoice,
} from './messages/group';
export { daySwapEvents, isExtraWorkoutDay, missedHighDay } from './food/energy-alerts';
export type { DaySwapEvent } from './food/energy-alerts';
export {
  AUTO_FINISH_PAD_MINUTES,
  BASE_FACTOR_MAX,
  BASE_FACTOR_MIN,
  BURN_ROUND_KCAL,
  CARDIO_MET_MAX,
  CARDIO_MET_MIN,
  DAY_BURN_CAP_KCAL,
  DEFAULT_BASE_FACTOR,
  SCAN_STALE_KG,
  SCAN_STALE_WEEKS,
  SESSION_BURN_CAP_KCAL,
  SESSION_MINUTES_MAX,
  SESSION_MINUTES_MIN,
  WALK_RUN_CUTOFF_KMH,
  bmrForDay,
  cardioMet,
  dayBurn,
  dayExpenditure,
  groupBurnByDay,
  plannedVsDone,
  sessionBurn,
  sessionMinutes,
  strengthMet,
  weekEnergy,
} from './nutrition/energy';
export type {
  BmrProfile,
  BmrResult,
  BmrScan,
  BmrSource,
  BmrStale,
  DayExpenditure,
  EnergyFlag,
  EnergyLog,
  EnergySet,
  SessionBurn,
  WeekEnergy,
  WeekLog,
  WeekPlannedDone,
  EnergyWeighIn,
} from './nutrition/energy';
export { KCAL_PER_G, calorieSplit, recipeCalorieSplit, recipeNutritionTable, recipeSteps, shownGrams } from './nutrition/recipe-nutrition';
export type { CalorieSplit, RecipeNutritionRow, RecipeNutritionTable, RecipeNutritionView } from './nutrition/recipe-nutrition';
export * from './nutrition/recipe-filters';

// P2a: weekday meal-slot pattern and suggested send time.
export { weekdayPattern, weekdayPatterns, PATTERN_SLOTS } from './insights/weekday-pattern';
export type { PatternDay, PatternSlot, PatternWeekState, WeekdayPatternOpts, WeekdayPatternResult } from './insights/weekday-pattern';
export { suggestedSendTime } from './insights/send-time';
export type { SendTimeKind, SendTimeOpts, SendTimeSource, SuggestedSendTime } from './insights/send-time';
export { CLIENT_RESET_PATH, clientAppSiteAssociation, clientResetRedirect } from './invites/client-reset-link';
export {
  CODE_ENTRY_DAYS,
  CREDIT_KEPT_DAYS,
  GRANT_DELAY_DAYS,
  LINK_VALID_DAYS,
  MONTHLY_PAYMENTS_TO_QUALIFY,
  REFERRAL_CREDIT_CAP,
  YEARLY_WAIT_DAYS,
  attachVerdict,
  canClaimCredit,
  codeStillAccepted,
  countedReferralMonths,
  creditExpiresAt,
  creditState,
  grantVerdict,
  isFullPricePayment,
  linkStillValid,
  normaliseReferralCode,
  referredQualification,
  selfReferralVerdict,
  addOneCalendarMonth,
  normaliseEmail,
  referrerVisibleStage,
} from './billing/referrals';
export type {
  AttachVerdict,
  ReferralCredit,
  ReferralIdentity,
  ReferralPair,
  ReferralParty,
  Referrer,
  ReferredPayment,
  ReferredQualification,
} from './billing/referrals';
export {
  COMMON_SHOPPING_ITEMS,
  SHOPPING_LIMITS,
  addItemsSuggestions,
  formatShoppingAmount,
  listNameProblem,
  mergeShoppingLines,
  newOwnItems,
  planShoppingLines,
  shoppingFromText,
  shoppingIsLiquid,
  shoppingRecipeServings,
  shoppingServingsDivisor,
  shoppingLineKey,
  shoppingListText,
  shoppingSummary,
  shoppingWeek,
  shoppingWeekLabel,
} from './food/shopping-list';
export { addedToast, entryButtonState, listShoppingLines, openCount, openingList, recipeEntryKeys, recipeEntryMeals, recipeListTarget, removeRecipeText } from './food/shopping-recipes';
export type { EntryBookRef, RecipeEntry, RecipeListTarget } from './food/shopping-recipes';
export type { AddedRecipe, AddItemChip, AddItemsSuggestions, NewOwnItem, ShoppingIngredient, ShoppingLine, ShoppingMeal, ShoppingRawLine, ShoppingRecipe, ShoppingTextRow, ShoppingUnit } from './food/shopping-list';
export { MY_PLAN_TEXT, futureLogReason, itemFacts, longDayLabel, mealCardText, planMadeForLine, planRunsLine, plannedDayLine, sheetDayLabel, stripDayNote } from './food/my-meal-plan';
export type { CardItem, MealCardText } from './food/my-meal-plan';
export { WEEK_MACRO_KCAL_MAX_SHARE, WEEK_MACRO_KCAL_MIN_SHARE, WEEK_MAX_HIGHER_DAYS, WEEK_TOTAL_TOLERANCE_KCAL, checkWeekDays, giveBackEvenly } from './food/week-plan-days';
export type { WeekDay, WeekDaysCheck } from './food/week-plan-days';
export { EVERYDAY_FOODS, everydayId } from './food/everyday-foods';
export type { EverydayFood } from './food/everyday-foods';
export { searchEveryday, searchWords } from './food/everyday-search';
export type { EverydayGroup, EverydayGroupKind, EverydaySearchResult } from './food/everyday-search';
export { ML_PER_CUP, ML_PER_FL_OZ, foodResultLine, volumeOfServing } from './food/food-result-line';
export type { ResultLineInput, UnitSystem } from './food/food-result-line';
export { PLAN_DAY_WORDS, dayTotalMark, differsBox, onOtherPlanLine, otherPlanEntry, planDayTargets, planFooterLine, planIssueWords, sameWeekPlan, weekTotalLine } from './food/plan-day-targets';
export type { BelowMinimumWords, DiffersBox, PlanBase, PlanDayRow, PlanIssueWords } from './food/plan-day-targets';
export { KCAL_LEFT_MEETS_SHARE, goalDifference, mealLeft, withinShare } from './food/kcal-left';
export { DAY_CLOSE_SHARE, dayLeft, leftList, type DayLeft, type DayLeftGoal, type DayLeftItem } from './food/day-left';
export type { GoalDifference, MealLeft, MealLeftInput } from './food/kcal-left';
export { formatIntakeProjection, intakeChangeOver, intakeProjection } from './nutrition/intake-projection';
export type { IntakeProjection, IntakeProjectionText, ProjectionDirection, ProjectionUnit } from './nutrition/intake-projection';
export { parseLabel, readLabel } from './nutrition/label/index';
export type { LabelNutrient, LabelOptions, LabelPass, LabelPoint, LabelQuad, LabelReading, LabelResult, LabelTextLine, LabelWord } from './nutrition/label/index';
export { completeLabel, hasNutrients, nutrientText, nutrientsOf, partialNote, sumNutrients, type NutrientSum } from './food/more-nutrients';
export {
  continueNumbers, editMarks, isMarked, markRuns, marksFromDb, marksToDb, MAX_RECIPE_MARKS, recipeStepRuns, toggleMark, toggleNumbers, trimMarked,
  type Selection as TextSelection, type TextMark, type TextRun,
} from './nutrition/recipe-marks';
export {
  cursorMoved, redoText, startTextEditor, styleIsOn, tapNumbers, tapStyle, typeText, undoText, type TextEditor, type TextEditorStep,
} from './nutrition/recipe-text-editor';
export {
  clockLabel,
  photoCountLabel,
  reportDeletedSentence,
  reportEditedLabel,
  reportVersionFacts,
  reportVersionRows,
  shownUntilLabel,
  wordsCameLater,
} from './messages/report-versions';
export type { ReportVersionFacts, ReportVersionKind, ReportVersionLine, ReportVersionRow } from './messages/report-versions';
export * from './nutrition/recipe-batch';
export { LEVEL_STEP_KCAL, levelDays, levelExtra, levelExtraForLowest, levelLimits, levelRatio, levelStep, levelTarget, type LevelGroup } from './food/week-level';
export { GOAL_MAX_GRAMS, GOAL_MAX_KCAL, dailyLimits, dailyStep, goalAtKcal, goalWithGrams, recommendedRange, sameGoal, type DailyLimits, type RecommendedRange } from './food/daily-calories';
export * from './assistant/index';

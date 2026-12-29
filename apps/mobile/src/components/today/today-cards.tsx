// Today's cards (approved TD boards, build 13): the workout photo card in its states, the rest day, the Streak and
// Newest sticker tiles, Food today and Community. Each card below the workout loads its own data (from the phone's
// copy first), so one slow read never holds up the rest.
import { useRouter, type Href } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { usePushOnce } from '@/lib/use-push-once';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { borderWidth, tapTarget, typeScale, type ThemeName } from '@caltracker/design-tokens';
import {
  formatLogDuration,
  localToday,
  logSetCount,
  setProgressText,
  type SetRange,
  type Units,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { Sticker } from '@/components/stickers/sticker';
import { Divider } from '@/components/ui';
import { Card } from '@/components/ui/card';
import { AddPill, IconTile, Pill } from '@/components/ui/kit-parts';
import { painterCardStyle } from '@/components/ui/painter-style';
import { CardPhoto, useCardPhoto } from '@/components/ui/card-photo';
import type { WorkoutPhoto } from '@/lib/workout-photos';
import { doneCardLog, phoneCopy, watchServerCopy, type WorkoutStatus } from '@/lib/active-log-logic';
import { dayCardLine } from '@/lib/meal-plan-logic';
import { useSession } from '@/lib/session';
import { useMealPlan } from '@/lib/use-meal-plan';
import { fetchLatestPosts, readCachedPosts } from '@/lib/today-api';
import {
  communityHeadline,
  doneLine,
  foodCard,
  foodLine,
  newCountLabel,
  postPreview,
  programChip,
  restNextText,
  stickerTile,
  streakTile,
  tilesShow,
  type UpNext,
  workoutFacts,
  zooHref,
} from '@/lib/today-logic';
import { fetchAwardBatched } from '@/lib/awards';
import { newBestCount } from '@/lib/awards-logic';
import { awardRetryDelayMs } from '@/lib/awards-retry';
import { fetchLog } from '@/lib/log-api';
import { useActiveLog } from '@/lib/use-active-log';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useCommunity } from '@/lib/use-community';
import { useFood } from '@/lib/use-food';
import { foodTodayHref } from '@/lib/food-logic';
import { useProgressFacts } from '@/lib/use-progress-facts';
import type { WorkoutSummary } from '@/lib/workouts';
import { planTotals } from '@/lib/workouts-plan';
import { onPhoto, palette, photoCard, photoTextShadow, pillFill, pressedOpacity, radius, TITLE_MAX_SCALE, trackFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '@/lib/use-large-text';
import { buttonLabelFit, stackedFill, stackWhenLarge, wrapWhenLarge } from '@/lib/large-text';
import { fontFamilyFor } from '@/theme/fonts';
import { Overline, useStacked } from './parts';
import { ChevronRight, DumbbellIcon, FlameIcon, MoonIcon, PeopleIcon, PawIcon, PlusIcon } from './icons';
import { SwapIcon, TickIcon, TrashIcon } from '@/components/ui/icons';
import type { SwapCardView, SwapLog } from '@/lib/workout-swap-logic';
import { extraDurationS, extraPlanLabel, type ExtraLog } from '@/lib/extra-logs';

/** The hero cards' corner (a little rounder than the other cards, as on the boards). */
export { HERO_RADIUS } from '@/components/ui/hero';
const HERO_RADIUS_LOCAL = 24;
/** The done row's green ✓ circle (pt), as tall as the title's first line. */
const DONE_TICK = 28;
/** The Newest sticker tile's sticker: the hero of the tile (head coach #48, 9 Dec), the name small under it. */
const STICKER_HERO = 76;

/** The coach chat (the root of the coach stack: Back returns to Today; the Coach screen opens from its header). */
export const COACH_CHAT_HREF = '/coach/chat';
/** The add-meal sheet. */
const ADD_MEAL_HREF = '/food/add';

/** Where the workout card goes: the Workouts tab's Preview screen (plan, totals and a sticky Start). */
export const previewHref = (id: string): Href => ({ pathname: '/plan/[id]', params: { id } });

// ---- Today's workout: the photo card (TD1, TD4) -------------------------------------------------------------

/** A workout in progress on this phone: "6 of 19 sets · next: Romanian Deadlift" and how far along it is. */
export type WorkoutProgress = { done: number; total: SetRange; next: string | null };

/** The copper "Start workout ›" / "Continue ›" on the photo card (copper on the dark card in both themes). */
function GoButton({ title, testID, onPress, busy, plain = false }: { title: string; testID: string; onPress: () => void; busy: boolean; plain?: boolean }) {
  const { text, space, bigLabel, colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      ph-label="log_start_workout"
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy, disabled: busy }}
      style={({ pressed }) => [styles.go, plain && { backgroundColor: colors.primary }, { paddingHorizontal: space[4.5], gap: space[2] }, pressed && styles.pressed]}
    >
      {busy ? <ActivityIndicator color={plain ? colors.onPrimary : photoCard.onPrimary} /> : null}
      <Text style={[text('button'), styles.goText, plain && { color: colors.onPrimary }, bigLabel()]} maxFontSizeMultiplier={1.6}>
        {`${title} ›`}
      </Text>
    </Pressable>
  );
}

export function WorkoutCard({
  workout,
  doc,
  status,
  progress,
  starting,
  onStart,
  onView,
  upNext = null,
  onSwap,
  chosen = null,
  swappedFrom = null,
  onPreview,
  line = null,
  onRemove,
  removing = false,
  photo: photoIn = null,
}: {
  workout: WorkoutSummary;
  /** The workout's photo across the card (workout-photos.ts); null: the plain dark card. */
  photo?: WorkoutPhoto | null;
  /** The whole plan, once read (for the time); null meanwhile. */
  doc: WorkoutDoc | null;
  status: WorkoutStatus | null;
  /** In progress on this phone: its ticked sets and what is next. */
  progress: WorkoutProgress | null;
  starting: boolean;
  /** Start (straight to the first set) or Continue. */
  onStart: () => void;
  /** Opens the finished workout's summary. */
  onView: (logId: string) => void;
  /** Once all of today's workouts are done: the next planned one, shown inside this done card. */
  upNext?: UpNext | null;
  /** Swap today's workout: shown as a small "Swap" pill when given (swapButtonVisible). */
  onSwap?: (() => void) | undefined;
  /**
   * The workout chosen instead of this one (swapped, not started yet): the card shows it like a planned workout, its
   * name and counts (none until read), with no program chip and no "Swapped" line (head coach).
   */
  chosen?: SwapCardView | null;
  /**
   * With `chosen`: "Swapped from <planned workout> · Undo" under the name (workout swap mockup, 8 Dec 2026). Undo goes
   * back to the planned workout until the swapped-in one is started.
   */
  swappedFrom?: { name: string; onUndo: () => void } | null;
  /** Tapping the card: the chosen workout's preview (or summary). Default: this workout's preview. Null: nothing to preview. */
  onPreview?: (() => void) | null;
  /** A line in place of the counts, while there are none (a blank workout the client added). */
  line?: string | null;
  /** A workout the client added to today: Remove, where Swap sits, until it is started. */
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { text, space, radius, lift, restyled, hairline, scheme, colors } = useTheme();
  const push = usePushOnce();
  const large = useLargeText();
  const photo = useCardPhoto(photoIn);
  // No photo: the kit hero card in the theme's own colours (Light: white with slate; Dark: graphite with copper). A photo keeps the dark photo card.
  const plain = !photo;
  const ink = plain ? { color: colors.text } : null;
  const ink2 = plain ? { color: colors.text2 } : null;
  const totals = doc ? planTotals(doc) : null;
  const name = chosen ? chosen.name : workout.name;
  const facts = chosen
    ? chosen.exercises === null
      ? []
      : workoutFacts(chosen.exercises, chosen.sets)
    : workoutFacts(totals?.exercises ?? workout.exerciseCount, totals?.sets ?? null);
  // The program day stays after a swap: today is still that day of the plan.
  const chip = programChip(workout.programDay ?? null);

  // Done: the card shrinks (TD4) and the next planned workout sits inside it.
  if (status?.kind === 'done') {
    return <DoneRow workout={workout} logId={status.logId} durationS={status.durationS} onView={onView} upNext={upNext} photo={photoIn} />;
  }

  const going = status?.kind === 'in_progress';
  const fraction = progress ? progress.done / Math.max(1, progress.total.max) : 0;
  // Tapping the card (not the button) opens the preview; while it is going, it carries on instead.
  const noPreview = onPreview === null && !going;
  const onCard = going ? onStart : (onPreview ?? (() => push(previewHref(workout.id))));
  const overline = going ? 'In progress' : chip ? `Today’s workout · ${chip}` : 'Today’s workout';
  const progressLine = going && progress && progress.total.max > 0 ? setProgressText(progress.done, progress.total) : null;
  const body = (
    <>
      {photo ? <CardPhoto photo={photo} testID={`today-photo-${workout.id}`} /> : null}
      {noPreview ? null : (
        <Pressable
          testID={`view-workout-${workout.id}`}
          onPress={onCard}
          accessibilityRole="button"
          accessibilityLabel={going ? `Continue ${name}` : `Preview ${name}`}
          accessibilityHint={going ? 'Carries on with the workout' : 'Shows the whole plan'}
          style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.cardPressed]}
        />
      )}
      <View pointerEvents="box-none" style={{ gap: space[2] }}>
        {/* The words don't catch taps (the card under them does), but VoiceOver and the tests still read them. */}
        <View pointerEvents="box-none" style={[styles.row, styles.spread, { gap: space[2] }, stackWhenLarge(large)]}>
          <View pointerEvents="none" style={[styles.flex, stackedFill(large), photo && styles.photoOverline]}>
            <Overline color={photo ? onPhoto.copper : plain ? colors.copperText : photoCard.copperText} style={photo && photoTextShadow}>
              {overline}
            </Overline>
          </View>
          {onSwap && !going ? (
            plain ? (
              <Pill testID={`today-swap-${workout.id}`} label="Swap" icon={<SwapIcon size={15} color={colors.text} />} onPress={onSwap} accessibilityLabel={`Swap ${name}`} accessibilityHint="Do a past workout or build your own instead" />
            ) : (
              <Pressable
                testID={`today-swap-${workout.id}`}
                onPress={onSwap}
                accessibilityRole="button"
                accessibilityLabel={`Swap ${name}`}
                accessibilityHint="Do a past workout or build your own instead"
                style={({ pressed }) => [styles.swapPill, { borderRadius: radius.pill, paddingHorizontal: space[3], gap: 6 }, hairline(), photo && styles.photoPill, pressed && styles.pressed]}
              >
                <SwapIcon size={15} color={photoCard.text} />
                <Text style={[text('sectionHeading'), styles.onPhoto]} maxFontSizeMultiplier={1.4}>
                  Swap
                </Text>
              </Pressable>
            )
          ) : null}
          {onRemove && !going ? (
            plain ? (
              <Pill testID={`today-remove-${workout.id}`} label="Remove" icon={<TrashIcon size={17} color={colors.text2} />} style={[{ gap: space[2] }, removing && styles.pressed]} onPress={removing ? undefined : onRemove} accessibilityLabel={`Remove ${name}`} />
            ) : (
              <Pressable
                testID={`today-remove-${workout.id}`}
                onPress={onRemove}
                disabled={removing}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${name}`}
                accessibilityState={{ disabled: removing }}
                style={({ pressed }) => [styles.swapPill, { borderRadius: radius.pill, paddingHorizontal: space[3], gap: 6 }, hairline(), photo && styles.photoPill, (pressed || removing) && styles.pressed]}
              >
                <TrashIcon size={16} color={photoCard.text} />
                <Text style={[text('sectionHeading'), styles.onPhoto]} maxFontSizeMultiplier={1.4}>
                  Remove
                </Text>
              </Pressable>
            )
          ) : null}
        </View>
        <View pointerEvents={swappedFrom && !going ? "box-none" : "none"} style={[styles.photoText, { gap: space[2] }]}>
          <Text
            style={[text('screenTitle'), styles.photoTitle, restyled && styles.photoTitleRefresh, photo && photoTextShadow, ink]}
            maxFontSizeMultiplier={TITLE_MAX_SCALE}
            numberOfLines={3}
          >
            {name}
          </Text>
          {swappedFrom && !going ? (
            <View pointerEvents="box-none" style={[styles.row, styles.swappedTag, { borderRadius: radius.pill, gap: 6 }, plain && { backgroundColor: colors.fill }]} testID={`today-swapped-from-${workout.id}`}>
              <Text style={[text('caption'), styles.onPhoto, styles.bold, ink]} numberOfLines={1}>
                {`Swapped from ${swappedFrom.name}`}
              </Text>
              <Text style={[text('caption'), styles.onPhoto2, ink2]}>·</Text>
              <Pressable
                testID={`today-swap-undo-${workout.id}`}
                onPress={swappedFrom.onUndo}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={`Undo swap, back to ${swappedFrom.name}`}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Text style={[text('caption'), styles.bold, styles.swappedUndo, plain && { color: colors.copperText }]}>Undo</Text>
              </Pressable>
            </View>
          ) : null}
          {going && progress ? (
            <>
              <Text style={[text('body'), styles.onPhoto, styles.bold, photo && [styles.photoMeta, photoTextShadow], ink]} testID={`today-progress-${workout.id}`}>
                {progressLine}
              </Text>
              {progress.next ? <Text style={[text('body'), styles.onPhoto2, styles.bold, photo && [styles.photoMeta, styles.photoMuted], ink2]}>{`Next: ${progress.next}`}</Text> : null}
              <View style={[styles.photoTrack, plain && { backgroundColor: colors.track }]}>
                <View style={[styles.photoFill, plain && { backgroundColor: colors.primary }, { width: `${Math.round(Math.min(1, fraction) * 100)}%` }]} />
              </View>
            </>
          ) : line !== null && facts.length === 0 ? (
            <Text style={[text('body'), styles.onPhoto2, styles.bold, photo && [styles.photoMeta, styles.photoMuted], ink2]}>{line}</Text>
          ) : chosen && facts.length === 0 ? null : (
            <View style={[styles.row, styles.wrap, photo && styles.photoMeta, { columnGap: space[2.5], rowGap: space[1] }]} testID={`today-meta-${workout.id}`} accessible accessibilityLabel={facts.join(' · ')}>
              {facts.map((f, i) => (
                <View key={f} style={[styles.row, { gap: space[2] }]}>
                  {i > 0 ? <View style={styles.metaSep} /> : null}
                  {i === 0 ? <DumbbellIcon color={photo ? onPhoto.text2 : plain ? colors.text2 : photoCard.text2} /> : null}
                  <Text style={[text('body'), styles.onPhoto2, styles.bold, photo && styles.photoMuted, ink2]}>{f}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
        {/* Side by side; at large text or on a narrow phone Preview wraps under Start (Swap drawing v7, 24 Dec 2026). */}
        <View pointerEvents="box-none" style={[styles.row, styles.wrap, { gap: space[2.5], marginTop: space[2] }]}>
          <GoButton title={going ? 'Continue' : 'Start workout'} testID={`start-${workout.id}`} onPress={onStart} busy={starting} plain={plain} />
          {going || noPreview ? null : (
            <Pressable
              testID={`today-preview-${workout.id}`}
              onPress={onCard}
              accessibilityRole="button"
              accessibilityLabel="Preview"
              accessibilityHint="Shows the whole plan"
              style={({ pressed }) => [
                styles.previewPill,
                { borderRadius: radius.pill, paddingHorizontal: space[4.5] },
                photo && styles.photoPill,
                plain && { backgroundColor: colors.card, borderColor: colors.line },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[text('button'), styles.onPhoto, photo && photoTextShadow, ink]} maxFontSizeMultiplier={1.6}>
                Preview
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </>
  );
  if (plain) {
    return (
      <Card variant="hero" testID={`today-workout-${workout.id}`} style={{ minHeight: 204, padding: space[4.5], gap: 0 }}>
        {body}
      </Card>
    );
  }
  return (
    <View testID={`today-workout-${workout.id}`} style={[styles.photoCard, { padding: space[4.5] + 2 }, lift('feature'), heroEdge(scheme), styles.photoShade, styles.photoEdge]}>
      {body}
    </View>
  );
}

/** Painter hero edge (rule 27): the accent border and the large shadow on the hero card only. */
const heroEdge = (scheme: ThemeName): ViewStyle => {
  const hero = painterCardStyle('hero', scheme);
  return { borderColor: hero.borderColor, borderWidth: hero.borderWidth, boxShadow: hero.boxShadow };
};

/** Painter L1 card (rule 26): card fill, edge hairline, shadow.md (kit style, no hand colours). */
const l1Card = (scheme: ThemeName): ViewStyle => painterCardStyle('l1', scheme);

/** "Lower Body done · 17 of 19 sets · 2 new bests · View log ›": the finished workout, one tap from its summary. */
function DoneRow({
  workout,
  logId,
  durationS,
  onView,
  upNext,
  withTime = false,
  photo: photoIn = null,
}: {
  /** The planned workout, or (an extra one) the log itself: its id is only for the test ids. */
  workout: Pick<WorkoutSummary, 'id' | 'name'>;
  logId: string;
  durationS: number;
  onView: (logId: string) => void;
  upNext: UpNext | null;
  /** An extra workout: the time beside the sets ("3 of 3 sets · 40 min"), as on the Workouts card. */
  withTime?: boolean;
  /** The workout's photo, the same one as on its Workouts card (workout-photos.ts); null: the plain card. */
  photo?: WorkoutPhoto | null;
}) {
  const { text, space, restyled, scheme } = useTheme();
  const photo = useCardPhoto(photoIn);
  const stacked = useStacked();
  // The phone's own copy first, the stored one included: after the app is opened again with a finished workout still
  // waiting to upload, the server's copy is older (the card said "0 of 3 sets" until the upload went through).
  const { log: stored, finishedLog, pending } = useActiveLog();
  const local = phoneCopy(logId, stored, finishedLog, pending);
  const [remote, setRemote] = useState<WorkoutLogDoc | null>(null);
  // The last copy the phone had: shown after the upload clears it, until the server's answer (read after that) is in.
  const [kept, setKept] = useState<WorkoutLogDoc | null>(null);
  useEffect(() => {
    if (local) setKept(local);
    return watchServerCopy(logId, local, fetchLog, setRemote);
  }, [logId, local]);
  // Kept with its workout, so another workout's count can never show for a moment.
  const [shown, setBests] = useState<{ logId: string; n: number | null } | null>(null);
  const bests = shown?.logId === logId ? shown.n : null;
  const log = doneCardLog(logId, local, remote, kept);
  // The award is saved ~5 s after finish: while it is missing for a workout just finished, ask again a few times.
  const finishedAt = log?.finishedAt ?? null;
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (attempt: number) =>
      void fetchAwardBatched(logId).then((a) => {
        if (!alive) return;
        setBests({ logId, n: a ? newBestCount(a) : null });
        const wait = a ? null : awardRetryDelayMs(finishedAt, Date.now(), attempt);
        if (wait !== null) timer = setTimeout(() => read(attempt + 1), wait);
      });
    read(0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [logId, finishedAt]);
  const counts = log ? logSetCount(log) : null;
  const line = doneLine(counts && counts.total.min > 0 ? setProgressText(counts.done, { min: counts.total.min, max: counts.total.min }) : null, bests, formatLogDuration(durationS), withTime);
  const summary = (
    <Pressable
      testID={`today-done-${workout.id}`}
      onPress={() => onView(logId)}
      accessibilityRole="button"
      accessibilityLabel={`${workout.name} done. ${line}`}
      accessibilityHint="Opens the workout summary"
      style={({ pressed }) => [
        !upNext && l1Card(scheme),
        { paddingHorizontal: space[4.5], paddingTop: space[4.5], paddingBottom: space[4], gap: space[2], minHeight: 64 },
        photo && !upNext && [styles.photoDone, styles.photoEdge],
        pressed && styles.pressed,
      ]}
    >
      {photo && !upNext ? <CardPhoto wide photo={photo} testID={`today-done-photo-${workout.id}`} /> : null}
      <View style={[styles.row, styles.top, { gap: space[2.5] }]}>
        <View style={styles.doneTick}>
          <TickIcon size={14} strokeWidth={4.2} color={palette.onSuccess} />
        </View>
        <Text
          testID={`done-${workout.id}`}
          style={[text('sectionHeading'), styles.flex, restyled && styles.doneTitleRefresh, photo && styles.photoTitleText]}
          numberOfLines={photo ? 3 : 2}
        >{`${workout.name} done`}</Text>
      </View>
      {/* Sets and bests at the card's left edge, the link at the right on the same line; large text: the link under them. */}
      <View style={stacked ? [styles.upNextStacked, { gap: space[1] }] : [styles.row, { gap: space[3] }]}>
        <Text style={[text('body'), styles.muted, !stacked && styles.flex, photo && styles.photoMuted]}>{line}</Text>
        <Text testID={`view-log-${workout.id}`} style={[text('sectionHeading'), styles.copper, photo && styles.photoCopper]}>
          View log ›
        </Text>
      </View>
    </Pressable>
  );
  if (!upNext) return summary;
  // All done today: the next planned workout sits inside the same card, under a hairline (approved Up next board). With
  // a photo, it spans both rows.
  return (
    <View style={[l1Card(scheme), styles.doneShell, styles.clip, photo && [styles.photoShade, styles.photoEdge]]}>
      {photo ? <CardPhoto wide photo={photo} testID={`today-done-photo-${workout.id}`} /> : null}
      {summary}
      <UpNextRow upNext={upNext} overPhoto={photo !== null} />
    </View>
  );
}

/** "UP NEXT · SATURDAY / Lower · Preview ›": the whole row opens the workout's preview (no Start: it's another day). */
function UpNextRow({ upNext, overPhoto = false }: { upNext: UpNext; overPhoto?: boolean }) {
  const { text, space } = useTheme();
  const push = usePushOnce();
  const stacked = useStacked();
  return (
    <Pressable
      testID="today-up-next"
      onPress={() => push(previewHref(upNext.id))}
      accessibilityRole="button"
      accessibilityLabel={upNext.accessibilityLabel}
      style={({ pressed }) => [
        stacked ? styles.upNextStacked : styles.row,
        { paddingHorizontal: space[4.5], paddingTop: space[3.5], paddingBottom: space[4], gap: stacked ? space[1] : space[3], minHeight: tapTarget.min },
        pressed && styles.pressed,
      ]}
    >
      {overPhoto ? <View style={[styles.photoDivider, { left: space[4.5], right: space[4.5] }]} /> : <Divider edge="top" inset={space[4.5]} insetEnd={space[4.5]} />}
      <View style={stacked ? undefined : styles.flex}>
        <Text style={[styles.upNextLabel, overPhoto && styles.photoCopper]}>{upNext.label}</Text>
        <Text testID="today-up-next-name" style={[text('body'), styles.bold, styles.ink, overPhoto && styles.photoTitleText]}>
          {upNext.name}
        </Text>
      </View>
      <Text style={[text('sectionHeading'), styles.copper, overPhoto && styles.photoCopper]}>Preview ›</Text>
    </Pressable>
  );
}

// ---- Rest day (TD2, TD3) ------------------------------------------------------------------------------------

/**
 * Today's planned workout after a swap: no separate "Swapped" card (owner, 15 Dec 2026). What the client did instead
 * shows like any other workout of today: the done row (its summary is one tap away; the swap info lives in View log) or,
 * still going, the going card with Continue.
 */
export function SwapLogCard({
  workout,
  swap,
  onOpen,
  onView,
}: {
  workout: WorkoutSummary;
  swap: SwapLog;
  /** Carries on with the swapped-in workout. */
  onOpen: (logId: string) => void;
  /** Opens its summary. */
  onView: (logId: string) => void;
}) {
  if (swap.status === 'completed') {
    return <DoneRow workout={{ id: workout.id, name: swap.name }} logId={swap.logId} durationS={0} onView={onView} upNext={null} />;
  }
  return (
    <WorkoutCard
      workout={{ ...workout, name: swap.name }}
      doc={null}
      status={{ kind: 'in_progress', logId: swap.logId }}
      progress={null}
      starting={false}
      onStart={() => onOpen(swap.logId)}
      onView={onView}
    />
  );
}

/**
 * A workout logged today that isn't on the plan (a rest day's "+ Add a workout", Workouts' "+ Log a workout not on
 * the plan"): done, the same row as a planned one ("Run done · … · View log ›"); still going, the quiet card with
 * Resume. It takes the rest day's place, so a client never thinks the workout was lost.
 */
export function ExtraCard({
  extra,
  onResume,
  onView,
  photo = null,
}: {
  extra: ExtraLog;
  /** Its photo once done, as on its Workouts card (workout-photos.ts, extraPhoto); null: the plain card. */
  photo?: WorkoutPhoto | null;
  /** Carries on with it. */
  onResume: (logId: string) => void;
  /** Opens its summary. */
  onView: (logId: string) => void;
}) {
  const { text, space, radius, lift, restyled, scheme } = useTheme();
  if (extra.status === 'completed') {
    return <DoneRow workout={{ id: extra.id, name: extra.name }} logId={extra.id} durationS={extraDurationS(extra)} onView={onView} upNext={null} withTime photo={photo} />;
  }
  return (
    <View testID={`today-extra-${extra.id}`} style={[l1Card(scheme), { padding: space[4.5], gap: space[2] }]}>
      <View style={[styles.swappedChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 3 }]}>
        <Text style={[text('caption'), styles.ink, styles.bold]}>In progress</Text>
      </View>
      <Text style={[text('sectionHeading'), styles.cardTitle]} numberOfLines={2}>
        {extra.name}
      </Text>
      <Text style={[text('body'), styles.muted]}>{extraPlanLabel(extra)}</Text>
      <Pressable
        testID={`today-extra-resume-${extra.id}`}
        onPress={() => onResume(extra.id)}
        accessibilityRole="button"
        accessibilityLabel={`Resume ${extra.name}`}
        style={({ pressed }) => [styles.smallButton, restyled && styles.whitePill, lift('button'), { paddingHorizontal: space[4.5], marginTop: space[1] }, pressed && styles.pressed]}
      >
        <Text style={text('sectionHeading')}>Resume ›</Text>
      </Pressable>
    </View>
  );
}

export function RestCard({
  next,
  today,
  onLogAnyway,
  compact = false,
}: {
  next: WorkoutSummary | null;
  today: string;
  /** "+ Add a workout": opens the Log a workout sheet. Left out (no button) when the coach doesn't allow it. */
  onLogAnyway?: (() => void) | undefined;
  /** Under today's extra workouts: no moon and no "Rest day", only "Next: …" or "+ Add a workout". */
  compact?: boolean;
}) {
  const { text, space, colors, lift, restyled } = useTheme();
  const push = usePushOnce();
  // Nothing left to say under an extra workout.
  if (compact && !next && !onLogAnyway) return null;
  // The rest day itself: the filled button, with a next workout or not (approved 24 Dec 2026).
  const addOnCard = compact ? undefined : onLogAnyway;
  const body = (
    <>
      {compact ? null : (
        <>
          <View style={[styles.row, { gap: space[3] }]}>
            <IconTile testID="today-rest-icon">
              <MoonIcon color={colors.primary} />
            </IconTile>
            <Overline color={colors.copperText}>Today</Overline>
          </View>
          <Text style={[text('screenTitle'), styles.restTitle]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            Rest day
          </Text>
        </>
      )}
      {next ? (
        <Text testID="today-next" style={[text('body'), styles.ink, styles.bold, styles.restText]}>
          <Text style={styles.muted}>Next: </Text>
          {restNextText(next.name, next.scheduledOn, today)}
        </Text>
      ) : null}
      {addOnCard || next ? (
        // Side by side; at large text sizes View goes under the first button.
        <View style={[styles.row, styles.wrap, { gap: space[2.5], marginTop: space[2] }]}>
          {addOnCard ? <AddPill label="Add a workout" testID="today-log-anyway" onPress={addOnCard} /> : null}
          {next ? (
            <Pressable
              testID="today-next-preview"
              onPress={() => push(previewHref(next.id))}
              accessibilityRole="button"
              accessibilityLabel={`View ${next.name}`}
              style={({ pressed }) => [styles.smallButton, restyled && styles.whitePill, lift('button'), { paddingHorizontal: space[4.5] }, pressed && styles.pressed]}
            >
              <Text style={text('sectionHeading')}>View</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {compact && !next && onLogAnyway ? (
        <Pressable
          testID="today-log-anyway"
          onPress={onLogAnyway}
          accessibilityRole="button"
          accessibilityLabel="Add a workout"
          style={({ pressed }) => [styles.smallButton, restyled && styles.whitePill, lift('button'), styles.row, { paddingHorizontal: space[4], gap: space[2], marginTop: space[2] }, pressed && styles.pressed]}
        >
          <PlusIcon color={colors.text} />
          <Text style={text('sectionHeading')}>Add a workout</Text>
        </Pressable>
      ) : null}
    </>
  );
  // No photo for a rest day, so it is the screen's Painter hero card (rule 3 option B: accent-tinted hairline and
  // top-left glow, with the moon in an icon tile; MJ feedback 19 Dec). Compact (under today's extra workouts) stays the
  // plain card, with the same inset as the extra workout's card above it, so the two left edges line up.
  if (!compact) {
    return (
      <Card variant="hero" testID="today-rest" style={{ padding: space[4.5], gap: space[2] }}>
        {body}
      </Card>
    );
  }
  return (
    <View testID="today-rest-more" style={[styles.restCard, { padding: space[4.5], gap: space[2] }, lift()]}>
      {body}
    </View>
  );
}

// ---- Food today --------------------------------------------------------------------------------------------

export function FoodCard({ refreshKey }: { refreshKey: number }) {
  const { text, space } = useTheme();
  const router = useRouter();
  const food = useFood();
  const today = localToday();
  const loadDay = food?.loadDay;
  // Audit 5: read today again whenever Today comes back into view (a meal changed on Food shows here at once).
  useFocusEffect(
    useCallback(() => {
      void loadDay?.(today);
    }, [loadDay, today, refreshKey]),
  );
  const meals = food?.mealsOn(today);
  // N3: today's own target from the coach's weekly plan (the base targets object itself when no plan applies), so Today
  // and the Food tab always agree on a Higher / Lower / Training / Rest day.
  const targets = food ? food.dayTarget(today).targets : null;
  const card = useMemo(() => (meals ? foodCard(meals, targets) : null), [meals, targets]);
  const line = useMemo(() => (meals ? foodLine(meals, targets) : null), [meals, targets]);
  const stacked = useStacked();
  // N4: the next planned meal as one neutral line ("Next: Lunch, Chicken rice bowl"), only while a plan has one open today.
  const plan = useMealPlan(today).view;
  const planLine = plan && !plan.plan.free && plan.next ? dayCardLine(plan, today) : null;
  const [pressed, setPressed] = useState(false);
  if (!card || !line) return null;

  const label = ['Food today', line.label, card.meals, planLine].filter(Boolean).join('. ');
  return (
    <Card variant="l1" testID="today-food" style={[{ gap: space[3] }, pressed && styles.pressed]}>
      {/* The whole card opens Food for today (MJ, 19 Dec). The button is drawn under the content as a sibling, never
          around Add meal, so the two taps can't nest; the content lets taps through to it, except on the Add pill. */}
      <Pressable
        testID="today-food-open"
        onPress={() => router.navigate(foodTodayHref(Date.now()))}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens Food for today"
        style={StyleSheet.absoluteFill}
      />
      {/* Large text: the title and Add meal stack, so neither is squeezed. */}
      <View pointerEvents="box-none" style={[stacked ? styles.foodStack : styles.row, { gap: space[2] }]}>
        <View pointerEvents="none" style={!stacked && styles.flex} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={[text('sectionHeading'), styles.cardTitle]}>Food today</Text>
        </View>
        <AddPill testID="today-add-meal" ph-label="log_add_meal" label="Add meal" onPress={() => router.push(ADD_MEAL_HREF)} />
      </View>
      <View pointerEvents="none" style={{ gap: space[3] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View testID="today-food-line" style={[stacked ? styles.column : styles.row, styles.top, { gap: space[4] }]}>
          {[card.calories, card.protein].map((bar, i) => (
            <View key={i} style={[stacked ? undefined : styles.flex, { gap: 6 }]}>
              <Text style={[text('body'), styles.barText]} numberOfLines={1}>
                <Text style={styles.heavy}>{i === 0 ? 'Calories ' : 'Protein '}</Text>
                <Text style={styles.muted}>{bar.value}</Text>
              </Text>
              {bar.fraction !== null ? (
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${Math.round(Math.min(1, bar.fraction) * 100)}%` }]} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
        <Text style={[text('caption'), styles.mealsLine]} numberOfLines={1}>
          {card.meals}
        </Text>
        {planLine ? (
          <Text style={text('caption')} numberOfLines={1} testID="today-plan-line">
            {planLine}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

// ---- Streak and Newest sticker: two tiles side by side (TD1) ------------------------------------------------

/** One of the two tiles under the workout: an icon well and a label, then its content. */
function Tile({ testID, icon, title, label, hint, onPress, children }: { testID: string; icon: ReactNode | null; title: string; label: string; hint: string; onPress: () => void; children: ReactNode }) {
  const { text, space } = useTheme();
  const stacked = useStacked();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={({ pressed }) => [!stacked && styles.flex, pressed && styles.pressed]}
    >
      {/* No icon (the Newest sticker tile, whose sticker is its picture): title, sticker and name share one centre axis. */}
      <Card variant="tile" style={[styles.tile, !stacked && styles.flex, { paddingBottom: space[4], gap: space[1] }, !icon && styles.tileCentred]}>
        <View style={[styles.row, { gap: space[2] }, !icon && styles.titleOnly]}>
          {icon ? <IconTile>{icon}</IconTile> : null}
          <Text style={[text('sectionHeading'), styles.tileTitle]} numberOfLines={icon ? undefined : 1}>
            {title}
          </Text>
        </View>
        {children}
      </Card>
    </Pressable>
  );
}

export function TodayTiles({ refreshKey }: { refreshKey: number }) {
  const { text, space, colors } = useTheme();
  const router = useRouter();
  const stacked = useStacked();
  // The app's one source for these numbers (useProgressFacts), so Today, Progress and the Zoo book always agree. While
  // the latest workout is still syncing or being awarded it says "Updating…" instead of numbers that are about to change.
  const { facts, hub, album, afterUpload } = useProgressFacts(refreshKey);
  const show = tilesShow(facts, afterUpload);
  const streak = useMemo(() => (facts.week ? streakTile(facts.week) : null), [facts.week]);
  const newest = facts.stickers?.newest ?? null;
  const sticker = facts.stickers ? stickerTile(newest) : null;
  const big = [text('screenTitle'), styles.tileBig];
  const quiet = [text('caption'), styles.muted];
  // Nothing saved to show, or (offline with a finished workout still on the phone) the saved numbers are behind it.
  const onlineOnly = <Text style={quiet}>Shows when you’re online.</Text>;

  return (
    <View style={[stacked ? styles.column : styles.row, styles.stretch, { gap: space[2.5] }]}>
      <Tile
        testID="today-week"
        icon={<FlameIcon color={colors.primary} />}
        title="Streak"
        label={show === 'updating' ? 'Streak: updating' : show === 'numbers' ? (streak?.label ?? 'Streak') : 'Streak'}
        hint="Opens You"
        onPress={() => router.navigate('/progress')}
      >
        {show === 'updating' ? (
          <Text style={big} testID="today-week-updating">
            Updating…
          </Text>
        ) : show === 'online-only' ? (
          onlineOnly
        ) : streak ? (
          <>
            <Text style={big} maxFontSizeMultiplier={1.6} testID="today-streak">
              {streak.big}
            </Text>
            <Text style={quiet}>{streak.caption}</Text>
            {streak.marks ? (
              <View style={[styles.row, styles.marks, { gap: space[2] }]}>
                {Array.from({ length: streak.marks.total }, (_, i) => (
                  <View key={i} style={[styles.mark, i < streak.marks!.filled && styles.markOn]} />
                ))}
              </View>
            ) : null}
          </>
        ) : hub.status === 'loading' ? (
          <ActivityIndicator color={colors.text} accessibilityLabel="Loading your streak" style={styles.start} />
        ) : (
          onlineOnly
        )}
      </Tile>
      <Tile
        testID="today-sticker"
        icon={newest && show === 'numbers' ? null : <PawIcon color={colors.primary} />}
        title="Newest sticker"
        label={show === 'updating' ? 'Newest sticker: updating' : show === 'numbers' ? (sticker?.label ?? 'Newest sticker') : 'Newest sticker'}
        hint="Opens your zoo book"
        onPress={() => router.navigate(zooHref())}
      >
        {show === 'updating' ? (
          <Text style={big} testID="today-sticker-updating">
            Updating…
          </Text>
        ) : show === 'online-only' ? (
          onlineOnly
        ) : sticker?.name && newest ? (
          // The sticker is the hero: large, with its name small and secondary under it.
          <View style={[styles.stickerHero, { gap: 2 }]}>
            <View testID="today-sticker-art">
              <Sticker stickerKey={newest.key} size={STICKER_HERO} shiny={newest.shiny} />
            </View>
            <Text style={[text('body'), styles.bold, styles.ink, styles.centreText]} maxFontSizeMultiplier={1.6} testID="today-sticker-name">
              {sticker.name}
            </Text>
            {sticker.caption ? <Text style={[quiet, styles.centreText]}>{sticker.caption}</Text> : null}
          </View>
        ) : sticker ? (
          <Text style={[text('body'), styles.ink, { marginTop: space[1] }]} testID="today-sticker-none">
            {sticker.caption}
          </Text>
        ) : album.status === 'loading' ? (
          <ActivityIndicator color={colors.text} accessibilityLabel="Loading your stickers" style={styles.start} />
        ) : (
          onlineOnly
        )}
      </Tile>
    </View>
  );
}

// ---- Community (TD1) ---------------------------------------------------------------------------------------

export function CommunityPeek({ units, refreshKey }: { units: Units; refreshKey: number }) {
  const { text, space, colors } = useTheme();
  const router = useRouter();
  const me = useSession().session?.user.id ?? null;
  const { community, ready, removed, coaches, blocked, unread, reported } = useCommunity();
  const large = useLargeText();
  const communityId = community?.id ?? null;
  const posts = useCachedLoad(
    me && communityId ? `${me}:${communityId}` : null,
    () => (me && communityId ? readCachedPosts(me, communityId) : Promise.resolve(null)),
    () => (me && communityId ? fetchLatestPosts(me, communityId, blocked) : Promise.resolve([])),
    refreshKey,
  );
  const headline = useMemo(() => {
    const newest = posts.data?.find((p) => !blocked.has(p.authorId) && !reported.has(p.id));
    if (!posts.data || !me) return null;
    return newest ? communityHeadline(postPreview(newest, { me, coaches, units })) : 'No posts yet. Say hello!';
  }, [posts.data, me, blocked, reported, coaches, units]);

  // No community (none, or taken out by the coach): nothing here; the Community screen explains.
  if (ready && (removed || !community)) return null;
  const loading = !ready || !community;
  const badge = loading ? null : newCountLabel(unread);
  // Largest text: beside the icon the words broke letter by letter, so they get a whole line under it.
  const words = (
    <View style={[styles.flex, large && styles.peekWordsLarge, { gap: 2 }]}>
      <Text style={[text('sectionHeading'), styles.rowTitle]} {...buttonLabelFit('Community', large)}>Community</Text>
      {headline && !loading ? (
        <Text style={[text('body'), styles.muted, styles.small]} numberOfLines={large ? undefined : 1} testID="today-community-line">
          {headline}
        </Text>
      ) : null}
    </View>
  );
  const body = (
    <>
      <IconTile>
        <PeopleIcon color={colors.primary} size={22} />
      </IconTile>
      {large ? null : words}
      {badge ? <View style={styles.newDot} testID="today-community-new" /> : null}
      {large ? <View style={styles.flex} /> : null}
      <ChevronRight color={colors.text} />
      {large ? words : null}
    </>
  );
  // Still loading: the card's shape, so the page doesn't jump when it arrives.
  if (loading) {
    return (
      <Card variant="row" testID="today-community-loading" style={[styles.peek, { gap: space[3.5] }, wrapWhenLarge(large)]}>
        {body}
      </Card>
    );
  }
  return (
    <Pressable
      testID="today-community"
      onPress={() => router.navigate('/community')}
      accessibilityRole="button"
      accessibilityLabel={['Community', headline, badge].filter(Boolean).join('. ')}
      accessibilityHint="Opens the community"
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card variant="row" style={[styles.peek, { gap: space[3.5] }, wrapWhenLarge(large)]}>
        {body}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // "Swapped from X · Undo" on a swapped card: a small frosted pill, the Undo in copper.
  swappedTag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, backgroundColor: photoCard.tagFill },
  swappedUndo: { color: onPhoto.copper },
  row: { flexDirection: 'row', alignItems: 'center' },
  column: { flexDirection: 'column' },
  top: { alignItems: 'flex-start' },
  stretch: { alignItems: 'stretch' },
  flex: { flex: 1, minWidth: 0 },
  start: { alignSelf: 'flex-start' },
  wrap: { flexWrap: 'wrap' },
  pressed: { opacity: pressedOpacity },
  ink: { color: palette.text },
  muted: { color: palette.text2 },
  copper: { color: palette.copperText },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  heavy: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  small: { fontSize: 14 },
  // Cards sit on the card colour: no border, no shadow (UI rules §2.8).
  // The photo card: dark in both themes, the workout's photo across it under the subtle shade (CardPhoto).
  photoCard: { backgroundColor: photoCard.bg, borderRadius: HERO_RADIUS_LOCAL, overflow: 'hidden', minHeight: 204 },
  cardPressed: { backgroundColor: photoCard.track, opacity: 0.25 },
  // Over a photo (theme.ts, onPhoto), except the done card (PHOTO_SHADE_WIDE): the title keeps to about PHOTO_TITLE_EDGE of the card, the overline and counts
  // to about PHOTO_TEXT_EDGE, over the stronger half of the shade; every word has the soft shadow.
  photoText: { maxWidth: '66%' },
  photoMeta: { maxWidth: '92%' },
  photoOverline: { maxWidth: '58%' },
  photoShade: { backgroundColor: onPhoto.shade },
  photoEdge: { borderWidth: 1, borderColor: onPhoto.cardEdge },
  photoDone: { backgroundColor: onPhoto.shade, overflow: 'hidden' },
  photoTitleText: { color: onPhoto.text, ...photoTextShadow },
  photoMuted: { color: onPhoto.text2, ...photoTextShadow },
  photoCopper: { color: onPhoto.copper, ...photoTextShadow },
  photoPill: { backgroundColor: onPhoto.pillFill, borderColor: onPhoto.pillEdge, borderWidth: 1 },
  photoDivider: { position: 'absolute', top: 0, height: 1, backgroundColor: onPhoto.divider },
  spread: { justifyContent: 'space-between' },
  // No fixed line height: it would clip the text at large Dynamic Type sizes.
  photoTitle: { fontSize: 32, color: photoCard.text, letterSpacing: -0.3 },
  // Light/dark-theme refresh: moderate workout titles (28 pt, the mockups).
  photoTitleRefresh: { fontSize: 28 },
  onPhoto: { color: photoCard.text },
  onPhoto2: { color: photoCard.text2, fontSize: 15 },
  metaSep: { width: 1, height: 14, backgroundColor: photoCard.track, marginRight: 4 },
  photoTrack: { height: 6, borderRadius: 3, backgroundColor: photoCard.track, overflow: 'hidden', marginTop: 2 },
  photoFill: { height: '100%', borderRadius: 3, backgroundColor: photoCard.meter },
  go: {
    alignSelf: 'flex-start',
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: photoCard.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  goText: { color: photoCard.onPrimary },
  previewPill: { minHeight: 52, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  swapPill: {
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    // The dark refresh: a 1 px field edge (hairline()).
    borderColor: photoCard.swapEdge,
    backgroundColor: photoCard.bg,
  },
  swappedChip: { alignSelf: 'flex-start', backgroundColor: palette.fill },
  restCard: { backgroundColor: palette.card, borderRadius: HERO_RADIUS_LOCAL, overflow: 'hidden' },
  restTitle: { fontSize: 32, letterSpacing: -0.3 },
  restText: { fontSize: 15.5 },
  doneTick: { width: DONE_TICK, height: DONE_TICK, borderRadius: DONE_TICK / 2, backgroundColor: palette.success, alignItems: 'center', justifyContent: 'center' },
  clip: { overflow: 'hidden' },
  /** The done card with Up next under it: the two rows carry the padding (18), so the card's own 16 and its 8 gap go. */
  doneShell: { padding: 0, gap: 0 },
  upNextStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  upNextLabel: {
    fontFamily: fontFamilyFor('sans', 800),
    fontSize: typeScale.caption.size.phone,
    letterSpacing: typeScale.caption.size.phone * 0.06,
    textTransform: 'uppercase',
    color: palette.copperText,
  },
  cardTitle: { fontSize: 17 },
  foodStack: { flexDirection: 'column', alignItems: 'flex-start' },
  barText: { fontSize: 14, color: palette.text },
  track: { height: 8, borderRadius: 4, backgroundColor: trackFill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: palette.meter },
  mealsLine: { color: palette.text2 },
  rowTitle: { fontSize: 16 },
  tile: { minHeight: 132 },
  tileCentred: { alignItems: 'center' },
  tileTitle: { fontSize: 14, flexShrink: 1 },
  tileBig: { fontSize: 24, marginTop: 6 },
  stickerHero: { alignItems: 'center' },
  centreText: { textAlign: 'center' },
  // The label alone keeps the icon well's 32 pt row, so the two tiles' first lines line up.
  titleOnly: { minHeight: 32, justifyContent: 'center', alignSelf: 'stretch' },
  marks: { marginTop: 'auto', paddingTop: 8 },
  mark: { flex: 1, height: 6, borderRadius: 3, backgroundColor: trackFill },
  markOn: { backgroundColor: palette.meter },
  newDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.brand },
  smallButton: {
    alignSelf: 'flex-start',
    minHeight: tapTarget.min,
    minWidth: 88,
    borderRadius: tapTarget.min / 2,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peek: { minHeight: 76, paddingVertical: 14 },
  peekWordsLarge: { flexGrow: 1, flexShrink: 0, flexBasis: '100%' },
  /** Light-theme refresh: secondary pills are white (with lift('button')'s outline and small shadow); dark: charcoal. */
  whitePill: { backgroundColor: pillFill },
  /** Light-theme refresh: "Upper Superset done" in the serif (an achievement). */
  doneTitleRefresh: { fontFamily: fontFamilyFor('serif', 700), fontSize: 22, lineHeight: 28 },
});

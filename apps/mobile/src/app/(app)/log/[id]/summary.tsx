import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import {
  buildSummaryView,
  canReopen,
  describePlanChanges,
  logVolumeKg,
  summaryPictureLine,
  summaryShape,
  type AwardResult,
  type RecapHistory,
  type PlanChangeDescription,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Platform, Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { borderWidth, groupSpace } from '@caltracker/design-tokens';
import { SaveImageButton } from '@/components/stickers/save-image-button';
import { OffScreen, ShareCard } from '@/components/stickers/share-card';
import { FitStickerCard } from '@/components/stickers/sticker-card';
import { useStickerSet2 } from '@/lib/use-new-stickers';
import { Button, Card, ErrorText, Screen, TextButton, Toast } from '@/components/ui';
import { awardNow, fetchAward } from '@/lib/awards';
import {
  SHARE_NOT_READY,
  prShareCard,
  shareHref,
  shareStillWaiting,
  shareTapStep,
  waitingShareStep,
  workoutShareCard,
} from '@/lib/community-share';
import { ActionMenu } from '@/components/log/action-menu';
import { useSaveCard, useSaveOnDemand } from '@/lib/use-save-card';
import { milestoneLine, summaryHero } from '@/lib/awards-logic';
import { changesHeading, effortLine, formatCommentTime, summaryHeadline, unfinishedLines } from '@/lib/active-log-logic';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { makeLeaveAfterPress } from '@/lib/leave-after-press';
import { useHub } from '@/lib/use-progress-data';
import { coachFirstName } from '@/lib/workouts-plan';
import { fontFamilyFor } from '@/theme/fonts';
import { SummaryLoading } from '@/components/log/summary-loading';
import { AmrapSummaryView, useAmrapSummary } from '@/components/log/amrap-summary-cards';
import { SummaryHeader } from '@/components/log/summary-cards';
import { SummaryPicture } from '@/components/log/summary-picture';
import { SummaryResult } from '@/components/log/summary-result';
import { fetchWorkoutDetail } from '@/lib/workouts-api';
import { IconButton, SectionLabel } from '@/components/ui/kit-parts';
import { LoggedByCoachPill } from '@/components/log/coach-logging-banner';
import { useCoachLogging } from '@/lib/coach-logging';
import { fetchComments, fetchEarlierLogs, fetchLog, type LogComment } from '@/lib/log-api';
import { planChanges } from '@/lib/log-flow-model';
import { useExerciseDetails } from '@/lib/use-exercise-details';
import { REOPEN_OFFLINE, useActiveLog } from '@/lib/use-active-log';
import { useUnits } from '@/lib/use-units';
import { exerciseCountLabel } from '@/lib/workout-swap-logic';
import { palette, pressedOpacity, tabletColumnMaxWidth } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '@/lib/use-large-text';
import { stackedFill, SUMMARY_MAX_SCALE } from '@/lib/large-text';
import { ChevronIcon } from '@/components/ui/icons';

const LOAD_FAILED = 'Couldn’t load this workout. Check your connection and try again.';
/** Saving the stickers usually takes a moment; after this long the summary says it is still saving. */
const AWARD_SLOW_MS = 10_000;
const AWARD_RETRY_MS = 2000;
const AWARD_RETRY_MAX_MS = 30_000;
/** Words in the lower part stop growing here, so they never break inside a word. */
const cap = { maxFontSizeMultiplier: SUMMARY_MAX_SCALE } as const;
/** The phone's time zone: which day a workout belongs to, as the Strength screen reads it. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

type Remote = { kind: 'loading' } | { kind: 'ok'; log: WorkoutLogDoc | null } | { kind: 'failed' };
type Comments = { kind: 'loading' } | { kind: 'ok'; comments: LogComment[] } | { kind: 'offline' };
/** The client's earlier finished logs for the progress recap: null while loading or with no signal (nothing compared). */
type Earlier = { forId: string; history: RecapHistory | null };

/**
 * A finished workout (approved Summary board): the progress recap (head coach #46: header, Total Load against the last
 * time this workout was done, each exercise against its last time, one overall %; components/log/progress-recap.tsx);
 * sets, skipped, time and weight; what the client told the coach; changes from the plan; the sticker with its
 * maths; a milestone (shown here once, never later as a surprise); the coach's comment; Share (save the summary as a
 * picture, or post to the community) and Done. Done goes back
 * to where the workout was opened from. Right after Finish it shows the log the phone remembers, so it works with no
 * signal; opened later (Today's done row, History) it reads the log from the server.
 */
export default function SummaryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { text, space, radius, device } = useTheme();
  // iPad: the same wider centred column as the logger.
  const maxWidth = device === 'tablet' ? tabletColumnMaxWidth : undefined;
  const large = useLargeText();
  const units = useUnits();
  const set2 = useStickerSet2();
  const { finishedLog, log: active, pending, reopen } = useActiveLog();
  // The phone's own copy first (it works with no signal): just finished, or still waiting to upload.
  const local =
    finishedLog?.id === id
      ? finishedLog
      : active?.id === id && active.status === 'completed'
        ? active
        : (pending.find((p) => p.id === id && p.status === 'completed') ?? null);

  const [remote, setRemote] = useState<Remote>({ kind: 'loading' });
  const [comments, setComments] = useState<Comments>({ kind: 'loading' });
  const [award, setAward] = useState<AwardResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [reopening, setReopening] = useState(false);
  const card = useRef<HostInstance>(null);
  const { saving, save: saveImage, toast: saveToast, clearToast } = useSaveCard(card);
  // "Save as image": the summary's own picture, drawn off screen only once it is asked for.
  const picture = useSaveOnDemand('own');
  const clearPictureToast = picture.clearToast;
  const clearToasts = useCallback(() => {
    clearToast();
    clearPictureToast();
  }, [clearToast, clearPictureToast]);
  const hasLocal = local !== null;
  const coach = useCoachLogging(id, false);
  const coachFirst = coachFirstName(useCoachProfile()?.name);
  // Earlier workouts' best sets (the Progress tab's saved series), for "Heaviest yet" (a true all-time weight max).
  const hub = useHub(attempt);
  const history = useMemo(() => (hub.data ? new Map(hub.data.exercises.map((e) => [e.exerciseId, e.points])) : null), [hub.data]);
  // The award normally arrives within a few seconds; after ~10 s without it, say so and offer Try again.
  const [slowAward, setSlowAward] = useState(false);
  const [shareMenu, setShareMenu] = useState(false);
  // Share tapped before the award arrived: the button shows busy and Share opens by itself once it is there.
  const [shareWaiting, setShareWaiting] = useState(false);
  // No award will come (the client was removed): stop asking, and Share says so.
  const [awardGone, setAwardGone] = useState(false);
  const [earlier, setEarlier] = useState<Earlier | null>(null);

  useEffect(() => {
    if (hasLocal) return;
    let alive = true;
    setRemote({ kind: 'loading' });
    fetchLog(id)
      .then((log) => alive && setRemote({ kind: 'ok', log }))
      .catch(() => alive && setRemote({ kind: 'failed' }));
    return () => {
      alive = false;
    };
  }, [id, hasLocal, attempt]);

  useEffect(() => {
    let alive = true;
    setComments({ kind: 'loading' });
    fetchComments(id)
      .then((c) => alive && setComments({ kind: 'ok', comments: c }))
      .catch(() => alive && setComments({ kind: 'offline' }));
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  // The stickers and personal bests this workout earned. Best effort: with no signal (or before the award is
  // stored) the row is simply left out.
  // Keeps asking (with growing gaps) while the screen is open, since the reveal's request may still be saving it. The
  // "still saving" note shows only right after Finish on this phone, never for an older workout (History, a coach's).
  // A workout finished on this phone also asks award-workout itself when none is stored (awardNow): the reveal's own
  // ask may have failed or given up (no signal, a slow upload), and nothing else asks again while this screen is open,
  // so Share never got ready (owner, 26 Dec 2026). An older workout is only read.
  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setSlowAward(false);
    setAwardGone(false);
    const slow = hasLocal ? setTimeout(() => alive && setSlowAward(true), AWARD_SLOW_MS) : undefined;
    const ask = () => (hasLocal ? awardNow(id) : fetchAward(id).then((a) => ({ award: a, gone: false })));
    const load = (wait: number): void =>
      void ask().then(({ award: a, gone }) => {
        if (!alive) return;
        if (a) {
          clearTimeout(slow);
          setSlowAward(false);
          setAward(a);
        } else if (gone) {
          clearTimeout(slow);
          setSlowAward(false);
          setAwardGone(true);
        } else {
          retry = setTimeout(() => load(Math.min(wait * 2, AWARD_RETRY_MAX_MS)), wait);
        }
      });
    load(AWARD_RETRY_MS);
    return () => {
      alive = false;
      clearTimeout(slow);
      clearTimeout(retry);
    };
  }, [id, attempt, hasLocal]);

  // Android: Done pops this screen only once its own press has settled and been drawn (see leave-after-press.ts: the
  // blank white screen after Done, Android device check 8 Dec 2026). iOS leaves at once, as before.
  const [leave] = useState(() =>
    makeLeaveAfterPress(Platform.OS, {
      afterPress: (fn) => void setTimeout(fn, 0),
      nextFrame: (fn) => void requestAnimationFrame(fn),
    }),
  );
  // Left another way while Done waits (hardware Back, blur, unmount): drop Done's navigation, or it would pop twice.
  useFocusEffect(
    useCallback(() => {
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        leave.cancel();
        return false; // the normal Back still happens
      });
      return () => {
        back.remove();
        leave.cancel();
        // Another screen opened over the summary: a Share tap still waiting for the award is given up, or the
        // composer would open over that screen later.
        setShareWaiting(shareStillWaiting('blur'));
      };
    }, [leave]),
  );
  const done = useCallback(() => leave(() => (router.canGoBack() ? router.back() : router.replace('/today'))), [leave, router]);

  const log = local ?? (remote.kind === 'ok' ? remote.log : null);
  const finished = log?.status === 'completed' ? log : null;
  // Share was tapped while the award was on its way: it opens by itself now that the award is here (the workout card,
  // or the choice of workout or PRs), and says "not ready" if it turns out none will come.
  useEffect(() => {
    const card = finished ? workoutShareCard(finished, award) : null;
    const hasPrCard = finished !== null && prShareCard(finished, award) !== null;
    const step = waitingShareStep({ waiting: shareWaiting, hasCard: card !== null, hasPrCard, awardGone });
    if (step === 'none') return;
    setShareWaiting(shareStillWaiting(step === 'refuse' ? 'refused' : 'opened'));
    if (step === 'refuse') Alert.alert(SHARE_NOT_READY);
    else if (step === 'menu') setShareMenu(true);
    else if (card) router.push(shareHref(card));
  }, [shareWaiting, finished, award, awardGone, router]);
  // Earlier workouts for the recap (once per log and per Try again). Without them the recap still shows this workout.
  useEffect(() => {
    if (!finished) return;
    let alive = true;
    fetchEarlierLogs(finished)
      .then((history) => alive && setEarlier({ forId: finished.id, history }))
      .catch(() => alive && setEarlier({ forId: finished.id, history: null }));
    return () => {
      alive = false;
    };
  }, [finished?.id, finished?.finishedAt, attempt]);
  const earlierLogs = finished && earlier?.forId === finished.id ? earlier.history : null;
  // Numbers: the shared compareWithLastSession (lib/summary-view.ts). Until the earlier workouts are known nothing is compared.
  const view = useMemo(
    () =>
      finished && units
        ? buildSummaryView(finished, earlierLogs?.logs ?? null, units, {
            strengthHistory: history,
            zeroHelp: hub.data?.zeroHelp ?? null,
            timeZone: timeZone(),
          })
        : null,
    [finished, earlierLogs, units, history, hub.data],
  );
  const amrapData = useAmrapSummary(log);
  // "Swapped for <planned workout name>": only when this log replaced a planned workout (log.swap); nothing if it can't be read.
  const replacesId = log?.swap?.replacesWorkoutId ?? null;
  const [plannedName, setPlannedName] = useState<{
    id: string;
    name: string;
  } | null>(null);
  useEffect(() => {
    if (!replacesId) return;
    let alive = true;
    fetchWorkoutDetail(replacesId)
      .then((d) => alive && d && setPlannedName({ id: replacesId, name: d.doc.name }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [replacesId]);
  const swappedFor = replacesId && plannedName?.id === replacesId ? plannedName.name : null;
  // The names of exercises swapped out: the log keeps only their ids.
  const swappedFrom = useMemo(
    () => (log ? log.blocks.flatMap((b) => b.exercises.flatMap((e) => (e.swappedFromExerciseId ? [e.swappedFromExerciseId] : []))) : []),
    [log],
  );
  const names = useExerciseDetails(swappedFrom);

  if (units === null || (log === null && remote.kind === 'loading')) {
    return (
      <Screen maxWidth={maxWidth}>
        <SummaryLoading
          back={
            <IconButton testID="summary-back" accessibilityLabel="Back" onPress={done}>
              <ChevronIcon direction="left" size={20} color={palette.ink} />
            </IconButton>
          }
        />
      </Screen>
    );
  }

  if (log === null || log.status !== 'completed') {
    return (
      <Screen maxWidth={maxWidth}>
        <Card>
          {remote.kind === 'failed' ? (
            <>
              <ErrorText code="workout_load_failed">{LOAD_FAILED}</ErrorText>
              <Button variant="secondary" title="Try again" onPress={() => setAttempt((n) => n + 1)} />
            </>
          ) : (
            <Text style={text('sectionHeading')}>
              {log === null
                ? 'Couldn’t find this workout.'
                : log.status === 'in_progress'
                  ? 'This workout is still going.'
                  : 'This workout wasn’t finished.'}
            </Text>
          )}
          <Button title="Done" testID="summary-done" onPress={done} />
        </Card>
      </Screen>
    );
  }

  const planned = planChanges(log, (exerciseId) => names[exerciseId]?.name ?? null);
  const changes = describePlanChanges([...planned, ...unfinishedLines(log)]);
  const said = effortLine(log.notes, coachFirst);
  // What can be shared: the workout and, when it set any, its PRs. Both need the award on the server (the database
  // builds the card from the log and its award), so until it arrives Share says so.
  const workoutCard = workoutShareCard(log, award);
  const mayReopen = canReopen(log, Date.now());
  // The big sticker with "Save image": the animal, or the bonus sticker that took its place (one sticker per workout).
  const hero = award ? summaryHero(award, logVolumeKg(log), units, log.name, set2) : null;
  const milestone = milestoneLine(award);
  const theirComments = comments.kind === 'ok' ? comments.comments : [];

  const addMissedSets = async () => {
    setShareWaiting(shareStillWaiting('reopen'));
    setReopening(true);
    try {
      const open = await reopen(log.id);
      // dismissTo, not replace: when this workout's logging screen is still open underneath, go back to that one (one
      // logging screen per workout; one-logging-screen.test.ts). With none underneath it takes this screen's place.
      router.dismissTo({ pathname: '/log/[id]', params: { id: open.id } });
    } catch (e) {
      Alert.alert(e instanceof Error && e.message ? e.message : REOPEN_OFFLINE);
    } finally {
      setReopening(false);
    }
  };

  const prCard = prShareCard(log, award);
  // Share opens its choices: "Save as image" (needs no sticker and no signal), then what can go to the community.
  const share = () => setShareMenu(true);
  // "Share this workout". Before the award is there: a workout just finished on this phone waits for it (it is being asked for above);
  // anything else has none coming and says so.
  const awardComing = hasLocal && !awardGone;
  const shareWorkout = () => {
    const step = shareTapStep(workoutCard !== null, awardComing);
    if (step === 'wait') return setShareWaiting(shareStillWaiting('wait'));
    if (step === 'not_ready' || !workoutCard) return Alert.alert(SHARE_NOT_READY);
    router.push(shareHref(workoutCard));
  };

  // AMRAPs are left out of the progress rows: they have their own cards (drawing frame 10).
  const shape = summaryShape(log, (view?.rows ?? []).map((r) => r.exerciseId));
  const amrap = { ...amrapData, only: shape.amrapOnly };

  const footer = (
    <View style={[styles.row, { gap: space[2.5] }]}>
      <Button variant="secondary" title="Share" testID="summary-share" busy={shareWaiting || picture.saving} onPress={share} maxFontScale={SUMMARY_MAX_SCALE} />
      <View style={styles.flex}>
        <Button title="Done" testID="summary-done" onPress={done} copper maxFontScale={SUMMARY_MAX_SCALE} />
      </View>
    </View>
  );

  return (
    <Screen footer={footer} maxWidth={maxWidth} toast={<Toast message={saveToast ?? picture.toast} onHide={clearToasts} testID="summary-save-toast" />}>
      <View style={{ gap: groupSpace.betweenCards }}>
        <SummaryHeader
          back={
            <IconButton testID="summary-back" accessibilityLabel="Back" onPress={done}>
              <ChevronIcon direction="left" size={20} color={palette.ink} />
            </IconButton>
          }
          name={log.name}
          countText={exerciseCountLabel(shape.exercises)}
        >
          <View style={{ gap: space[1], marginTop: space[1] }}>
            <Text style={[text('sectionHeading'), styles.doneLabel]} {...cap}>{log.autoFinished ? 'Finished for you' : 'Workout done ✓'}</Text>
            {/* LG5: "Logged by Luca" when the coach logged it for the client. */}
            {coach.byCoach ? <LoggedByCoachPill coachFirst={coachFirst} maxScale={SUMMARY_MAX_SCALE} /> : null}
            <Text testID="summary-sets" style={[text('body'), styles.bold]} {...cap}>
              {summaryHeadline(log)}
            </Text>
            {said ? (
              <Text testID="summary-effort" style={[text('body'), styles.soft]} {...cap}>
                {said}
              </Text>
            ) : null}
            {swappedFor ? (
              <Text testID="summary-swapped-for" style={[text('body'), styles.soft]} {...cap}>
                {`Swapped for ${swappedFor}`}
              </Text>
            ) : null}
          </View>
        </SummaryHeader>

        {view ? <SummaryResult view={view} amrap={amrap} /> : <AmrapSummaryView cards={amrap.cards} details={amrap.details} hero={amrap.only} />}
        {view && picture.mounted ? (
          <OffScreen>
            <SummaryPicture ref={picture.shot} name={log.name} line={summaryPictureLine(log, timeZone())} view={view} amrap={amrap} onReady={picture.onReady} />
          </OffScreen>
        ) : null}

        {changes.count > 0 ? <ChangesBox heading={changesHeading(log, planned.length)} changes={changes} /> : null}

        {hero ? (
          <View testID="summary-sticker" style={{ gap: groupSpace.betweenCards }}>
            <SectionLabel maxScale={SUMMARY_MAX_SCALE}>Stickers</SectionLabel>
            <FitStickerCard data={hero.card} labelPrefix={hero.heading} testID="summary-card" />
            <SaveImageButton testID="summary-save-image" saving={saving} onSave={() => void saveImage()} maxFontScale={SUMMARY_MAX_SCALE} />
            <OffScreen>
              <ShareCard ref={card} data={hero.card} />
            </OffScreen>
          </View>
        ) : null}
        {milestone ? (
          <View testID="summary-milestone" style={[styles.row, styles.celebrate, { borderRadius: radius.card, padding: space[3.5], gap: space[3] }]}>
            <Text style={[text('screenTitle'), styles.ink]} {...cap}>🏆</Text>
            <Text style={[text('sectionHeading'), styles.flex]} {...cap}>{`${milestone}!`}</Text>
          </View>
        ) : null}

        {theirComments.length > 0 ? (
          <View
            testID="summary-comments"
            style={[
              styles.outlined,
              {
                borderRadius: radius.input + 2,
                padding: space[3],
                gap: space[2],
              },
            ]}
          >
            <Text style={text('sectionHeading')} {...cap}>{`${coachFirst ?? 'Your coach'} commented`}</Text>
            {theirComments.map((c) => (
              <View key={c.id} testID={`comment-${c.id}`} style={{ gap: 2 }}>
                <Text style={text('body')} {...cap}>{c.body}</Text>
                <Text style={[text('caption'), styles.soft]} {...cap}>{formatCommentTime(c.createdAt)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {slowAward ? (
          <View
            testID="summary-award-slow"
            style={[
              styles.row,
              styles.slow,
              large && styles.slowStacked,
              {
                borderRadius: radius.input + 2,
                padding: space[3],
                gap: large ? 10 : space[2.5],
              },
            ]}
          >
            <Text style={[text('body'), large ? stackedFill(true) : styles.flex]} {...cap}>Saving stickers…</Text>
            <Button variant="secondary" title="Try again" testID="summary-award-retry" onPress={() => setAttempt((n) => n + 1)} maxFontScale={SUMMARY_MAX_SCALE} />
          </View>
        ) : null}

        <ActionMenu
          title={shareMenu ? 'Share' : null}
          items={[
            {
              title: 'Save as image',
              testID: 'summary-save-as-image',
              onPress: () => void picture.save(),
            },
            {
              title: 'Share this workout',
              testID: 'summary-share-workout',
              onPress: shareWorkout,
            },
            ...(prCard
              ? [
                  {
                    title: 'Share your PRs',
                    testID: 'summary-share-prs',
                    onPress: () => router.push(shareHref(prCard)),
                  },
                ]
              : []),
          ]}
          onClose={() => setShareMenu(false)}
        />

        {mayReopen ? <TextButton title="Add missed sets" testID="summary-reopen" onPress={() => void addMissedSets()} maxScale={SUMMARY_MAX_SCALE} /> : null}
        {reopening ? <ActivityIndicator color={palette.ink} accessibilityLabel="Opening" /> : null}
      </View>
    </Screen>
  );
}

/** Changes folded open on their own when there are this many or fewer; more start folded to the counts. */
const CHANGES_OPEN_MAX = 3;

/**
 * Changes from the plan (head coach feedback, 8 Dec): the counts ("Swapped 1 · Added 6") under the heading, and one
 * short line per change ("Added Face Pull"), folded away behind the counts when there are more than a few.
 */
function ChangesBox({ heading, changes }: { heading: string; changes: PlanChangeDescription }) {
  const { text, space, radius, lift } = useTheme();
  const foldable = changes.count > CHANGES_OPEN_MAX;
  const [open, setOpen] = useState(!foldable);
  return (
    <View testID="summary-changes" style={[styles.changesCard, { borderRadius: radius.card, padding: space[3], gap: space[1] }, lift('card')]}>
      <Pressable
        testID="summary-changes-toggle"
        disabled={!foldable}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole={foldable ? 'button' : 'header'}
        accessibilityState={foldable ? { expanded: open } : undefined}
        accessibilityLabel={`${heading}: ${changes.headline}`}
        accessibilityHint={foldable ? (open ? 'Hides the list' : 'Shows each change') : undefined}
        style={({ pressed }) => [styles.row, { gap: space[2] }, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.flex}>
          <Text style={text('sectionHeading')} {...cap}>{heading}</Text>
          <Text testID="summary-changes-counts" style={[text('body'), styles.soft]} {...cap}>
            {changes.headline}
          </Text>
        </View>
        {foldable ? <ChevronIcon direction={open ? 'up' : 'down'} size={18} color={palette.text2} /> : null}
      </Pressable>
      {open
        ? changes.items.map((c, i) => (
            <Text key={i} testID={`summary-change-${i}`} style={text('body')} {...cap}>
              <Text style={styles.bold}>{c.verb}</Text>
              {` ${c.text}`}
            </Text>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  centre: { alignItems: 'center' },
  doneLabel: { color: palette.ink, fontSize: 14 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  ink: { color: palette.ink },
  soft: { color: palette.text2 },
  grey: { backgroundColor: palette.surface },
  // The standard card (head coach review, 8 Dec: the grey box nearly vanished on cream in Light).
  changesCard: {
    backgroundColor: palette.card,
    borderWidth: borderWidth.card,
    borderColor: palette.border,
  },
  outlined: {
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.border,
  },
  celebrate: { backgroundColor: palette.celebrateBg },
  slow: { backgroundColor: palette.celebrateBg },
  // Largest text: the words on top, the button under them at full width.
  slowStacked: { flexDirection: 'column', alignItems: 'stretch' },
});

// The redesigned Today's cards (approved boards 1 and 2: workout day and rest day). Each card below the workout loads
// its own data (from the phone's copy first), so one slow read never holds up the rest.
import { useRouter, type Href } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth, tapTarget, typeScale } from '@caltracker/design-tokens';
import {
  formatLogDuration,
  localToday,
  logSetCount,
  setProgressText,
  STICKERS,
  type SetRange,
  type Units,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { Sticker } from '@/components/stickers/sticker';
import { Button, Hero as HeroSurface, TextButton } from '@/components/ui';
import type { WorkoutStatus } from '@/lib/active-log-logic';
import { useSession } from '@/lib/session';
import { fetchLatestPosts, readCachedPosts } from '@/lib/today-api';
import {
  agoText,
  coachPreview,
  communityHeadline,
  doneLine,
  foodCard,
  foodLine,
  goalStripDays,
  newCountLabel,
  postPreview,
  programChip,
  restNextLine,
  restPreviewLabel,
  unreadLabel,
  type UpNext,
  weekTile,
  workoutMeta,
  zooHref,
} from '@/lib/today-logic';
import { fetchAward } from '@/lib/awards';
import { newBestCount } from '@/lib/awards-logic';
import { goalCountdown } from '@/lib/coach-tab';
import { fetchLog } from '@/lib/log-api';
import { useActiveLog } from '@/lib/use-active-log';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useCommunity } from '@/lib/use-community';
import { useFood } from '@/lib/use-food';
import { useMessages } from '@/lib/use-messages';
import { useProgressFacts } from '@/lib/use-progress-facts';
import type { WorkoutSummary } from '@/lib/workouts';
import { planTotals } from '@/lib/workouts-plan';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { Overline, useStacked } from './parts';
import { CalendarIcon, ChevronRight, PeopleIcon, TrophyIcon } from './icons';

/** The hero cards' corner (a little rounder than the other cards, as on the boards). */
export { HERO_RADIUS } from '@/components/ui/hero';
const STICKER = 48;
const HERO_RADIUS_LOCAL = 24;


/** The coach chat, with the Coach screen underneath it (Back lands on the coach's profile). */
export const COACH_CHAT_HREF = '/coach/chat';
/** The Coach screen (the goal lives there). */
const COACH_HREF = '/coach';
/** The add-meal sheet. */
const ADD_MEAL_HREF = '/food/add';

/** Where Preview goes: the Workouts tab's Preview screen (plan, totals and a sticky Start). */
export const previewHref = (id: string): Href => ({ pathname: '/plan/[id]', params: { id } });

/**
 * The big card at the top of Today: the copper-gradient hero for today's workout (one per screen, UI rules §2.10);
 * any other tone is a plain card (the new-client coach card).
 */
export function Hero({ tone, children, testID }: { tone: 'card' | 'blue' | 'drop'; children: ReactNode; testID?: string }) {
  const { space } = useTheme();
  if (tone === 'card') return <HeroSurface testID={testID}>{children}</HeroSurface>;
  return (
    <View testID={testID} style={[styles.plainHero, { padding: space[4.5], gap: space[2.5] }]}>
      {children}
    </View>
  );
}

// ---- Today's workout ---------------------------------------------------------------------------------------

/** A workout in progress on this phone: "6 of 19 sets · next: A1 Romanian Deadlift" and how far along it is. */
export type WorkoutProgress = { done: number; total: SetRange; next: string | null };

export function WorkoutCard({
  workout,
  doc,
  status,
  progress,
  starting,
  onStart,
  onView,
  upNext = null,
}: {
  workout: WorkoutSummary;
  /** The whole plan, once read (for the sets and time); null meanwhile. */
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
}) {
  const { text, space } = useTheme();
  const router = useRouter();
  const stacked = useStacked();
  const totals = doc ? planTotals(doc) : null;
  const meta = workoutMeta(totals?.exercises ?? workout.exerciseCount, totals);
  const chip = programChip(workout.programDay ?? null);

  // Done: the card shrinks to one row (approved Today states board) and the food card moves up under it.
  if (status?.kind === 'done') {
    return <DoneRow workout={workout} logId={status.logId} durationS={status.durationS} onView={onView} upNext={upNext} />;
  }

  const going = status?.kind === 'in_progress';
  const fraction = progress ? progress.done / Math.max(1, progress.total.max) : 0;
  return (
    <Hero tone="card" testID={`today-workout-${workout.id}`}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Overline>{going ? 'Today’s workout · In progress' : 'Today’s workout'}</Overline>
        </View>
        {chip && !going ? (
          <View style={[styles.chip, { paddingHorizontal: space[2.5], paddingVertical: space[1] }]}>
            <Text style={[text('caption'), styles.chipText]} accessibilityLabel={`Program ${workout.programName ?? ''}, ${chip}`}>
              {chip}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[text('screenTitle'), styles.heroTitle]} accessibilityRole="header">
        {workout.name}
      </Text>
      {going && progress ? (
        <>
          <View
            style={styles.progressTrack}
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: progress.total.max, now: progress.done }}
            accessibilityLabel="Sets ticked"
          >
            <View style={[styles.progressFill, { width: `${Math.round(Math.min(1, fraction) * 100)}%` }]} />
          </View>
          <Text style={[text('body'), styles.meta, styles.bold]} testID={`today-progress-${workout.id}`}>
            {[setProgressText(progress.done, progress.total), progress.next ? `next: ${progress.next}` : null].filter(Boolean).join(' · ')}
          </Text>
        </>
      ) : (
        <Text style={[text('body'), styles.meta]} testID={`today-meta-${workout.id}`}>
          {meta}
        </Text>
      )}
      <View style={[stacked || going ? styles.column : styles.row, { gap: space[2.5], marginTop: space[1] }, !stacked && !going && styles.top]}>
        <View style={stacked || going ? undefined : styles.flex}>
          <Button
            title={going ? 'Continue' : 'Start workout'}
            testID={`start-${workout.id}`}
            ph-label="log_start_workout"
            onPress={onStart}
            busy={starting}
          />
        </View>
        {going ? null : (
          <Button variant="secondary" title="Preview" testID={`view-workout-${workout.id}`} onPress={() => router.push(previewHref(workout.id))} />
        )}
      </View>
    </Hero>
  );
}

/** "Lower Body done · 17 of 19 sets · 2 new bests · Summary ›": the finished workout, one tap from its summary. */
function DoneRow({
  workout,
  logId,
  durationS,
  onView,
  upNext,
}: {
  workout: WorkoutSummary;
  logId: string;
  durationS: number;
  onView: (logId: string) => void;
  upNext: UpNext | null;
}) {
  const { text, space } = useTheme();
  const { finishedLog, pending } = useActiveLog();
  const local = finishedLog?.id === logId ? finishedLog : (pending.find((p) => p.id === logId) ?? null);
  const [remote, setRemote] = useState<WorkoutLogDoc | null>(null);
  const [bests, setBests] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    if (!local) void fetchLog(logId).then((l) => alive && setRemote(l), () => undefined);
    void fetchAward(logId).then((a) => alive && setBests(a ? newBestCount(a) : null));
    return () => {
      alive = false;
    };
  }, [logId, local]);
  const log = local ?? remote;
  const counts = log ? logSetCount(log) : null;
  const line = doneLine(counts ? setProgressText(counts.done, { min: counts.total.min, max: counts.total.min }) : null, bests, formatLogDuration(durationS));
  const summary = (
    <Pressable
      testID={`today-done-${workout.id}`}
      onPress={() => onView(logId)}
      accessibilityRole="button"
      accessibilityLabel={`${workout.name} done. ${line}`}
      accessibilityHint="Opens the workout summary"
      style={({ pressed }) => [
        styles.row,
        { padding: space[3.5], gap: space[3], minHeight: 64 },
        !upNext && [styles.quiet, styles.doneCard],
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.doneTick}>
        <Text style={[text('sectionHeading'), styles.onSuccess]}>✓</Text>
      </View>
      <View style={styles.flex}>
        <Text testID={`done-${workout.id}`} style={text('sectionHeading')} numberOfLines={2}>{`${workout.name} done`}</Text>
        <Text style={[text('body'), styles.muted]}>{line}</Text>
      </View>
      <Text testID={`view-log-${workout.id}`} style={[text('sectionHeading'), styles.copper]}>
        Summary ›
      </Text>
    </Pressable>
  );
  if (!upNext) return summary;
  // All done today: the next planned workout sits inside the same card, under a hairline (approved Up next board).
  return (
    <View style={[styles.quiet, styles.doneCard, styles.clip]}>
      {summary}
      <UpNextRow upNext={upNext} />
    </View>
  );
}

/** "UP NEXT · SATURDAY / Lower · Preview ›": the whole row opens the workout's preview (no Start: it's another day). */
function UpNextRow({ upNext }: { upNext: UpNext }) {
  const { text, space } = useTheme();
  const router = useRouter();
  const stacked = useStacked();
  return (
    <Pressable
      testID="today-up-next"
      onPress={() => router.push(previewHref(upNext.id))}
      accessibilityRole="button"
      accessibilityLabel={upNext.accessibilityLabel}
      style={({ pressed }) => [
        stacked ? styles.upNextStacked : styles.row,
        styles.hairline,
        { paddingHorizontal: space[3.5], paddingVertical: space[3], gap: stacked ? space[1] : space[2.5], minHeight: tapTarget.min },
        pressed && styles.pressed,
      ]}
    >
      <View style={stacked ? undefined : styles.flex}>
        <Text style={styles.upNextLabel}>{upNext.label}</Text>
        <Text testID="today-up-next-name" style={[text('body'), styles.bold, styles.ink]}>
          {upNext.name}
        </Text>
      </View>
      <Text style={[text('sectionHeading'), styles.copper]}>Preview ›</Text>
    </Pressable>
  );
}

// ---- Rest day ----------------------------------------------------------------------------------------------

export function RestCard({
  next,
  today,
  coachName,
  onLogAnyway,
}: {
  next: WorkoutSummary | null;
  today: string;
  /** For "Luca is building your plan" when nothing is planned ahead. */
  coachName: string | null;
  onLogAnyway: () => void;
}) {
  const { text, space } = useTheme();
  const router = useRouter();
  const first = coachName?.trim().split(/\s+/)[0] || 'Your coach';
  return (
    <View testID="today-rest" style={[styles.restCard, { borderRadius: 18, padding: space[3.5], gap: space[1] }]}>
      <Text style={[text('sectionHeading'), styles.restTitle]} accessibilityRole="header">
        {next ? 'Rest day' : `${first} is building your plan`}
      </Text>
      <Text testID={next ? 'today-next' : 'today-no-plan'} style={[text('body'), styles.ink]}>
        {next ? restNextLine(next.name, next.scheduledOn, today) : 'Next workout coming soon'}
      </Text>
      <View style={[styles.row, styles.wrap, { gap: space[2], marginTop: space[2] }]}>
        {next ? (
          <Pressable
            testID="today-next-preview"
            onPress={() => router.push(previewHref(next.id))}
            accessibilityRole="button"
            accessibilityLabel={`Preview ${next.name}`}
            style={({ pressed }) => [styles.smallButton, { paddingHorizontal: space[3.5] }, pressed && styles.pressed]}
          >
            <Text style={text('sectionHeading')}>{restPreviewLabel(next.scheduledOn, today)}</Text>
          </Pressable>
        ) : null}
        <TextButton title="Log a workout anyway" testID="today-log-anyway" onPress={onLogAnyway} />
      </View>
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
  useEffect(() => {
    void loadDay?.(today);
  }, [loadDay, today, refreshKey]);
  const meals = food?.mealsOn(today);
  const card = useMemo(() => (meals ? foodCard(meals, food?.targets ?? null) : null), [meals, food?.targets]);
  const line = useMemo(() => (meals ? foodLine(meals, food?.targets ?? null) : null), [meals, food?.targets]);
  const stacked = useStacked();
  if (!card || !line) return null;

  return (
    <View testID="today-food" style={[styles.card, { paddingHorizontal: space[4], paddingVertical: space[4], gap: space[3] }]}>
      {/* Large text: the title and + Add meal stack, so neither is squeezed. */}
      <View style={[stacked ? styles.foodStack : styles.row, { gap: space[2] }]}>
        <Text style={[text('sectionHeading'), styles.cardTitle, !stacked && styles.flex]} accessibilityRole="header">
          Food today
        </Text>
        <Pressable
          testID="today-add-meal"
          ph-label="log_add_meal"
          onPress={() => router.push(ADD_MEAL_HREF)}
          accessibilityRole="button"
          accessibilityLabel="Add meal"
          style={({ pressed }) => [styles.addMeal, { paddingHorizontal: space[4] }, pressed && styles.pressed]}
        >
          <Text style={text('sectionHeading')}>+ Add meal</Text>
        </Pressable>
      </View>
      <View testID="today-food-line" accessible accessibilityLabel={line.label} style={[stacked ? styles.column : styles.row, styles.top, { gap: space[4] }]}>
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
    </View>
  );
}

// ---- The coach's goal (kept for the new-client screen) ------------------------------------------------------

/** "GOAL  Run a 5K under 30 min  49 days": the goal the coach set, one tap from the Coach screen. Hidden without one. */
export function GoalStrip() {
  const { text, space } = useTheme();
  const router = useRouter();
  const coach = useCoachProfile();
  const goal = coach?.goal ?? null;
  if (!goal) return null;
  const days = goalStripDays(goalCountdown(goal.targetDate, localToday()));
  return (
    <Pressable
      testID="today-goal"
      onPress={() => router.push(COACH_HREF)}
      accessibilityRole="button"
      accessibilityLabel={`Goal: ${goal.goal}${days ? `, ${days}` : ''}`}
      accessibilityHint="Opens your coach"
      style={({ pressed }) => [styles.row, styles.card, { paddingHorizontal: space[3.5], paddingVertical: space[3], gap: space[2.5], minHeight: 52 }, pressed && styles.pressed]}
    >
      <Text style={[text('caption'), styles.goalLabel]}>GOAL</Text>
      <Text style={[text('body'), styles.bold, styles.flex]} numberOfLines={2}>
        {goal.goal}
      </Text>
      {days ? <DaysTag days={days} /> : null}
    </Pressable>
  );
}

/** "45 days": a copper outline tag (copper text marks achievements and goals only, UI rules §2.5). */
function DaysTag({ days }: { days: string }) {
  const { text, space } = useTheme();
  return (
    <View style={[styles.daysTag, { paddingHorizontal: space[2.5] }]}>
      <Text style={[text('caption'), styles.daysText]} maxFontSizeMultiplier={1.4}>
        {days}
      </Text>
    </View>
  );
}

/** A round icon well on the left of a row (the goal's trophy, the week's calendar). */
function IconWell({ children }: { children: ReactNode }) {
  return <View style={styles.well}>{children}</View>;
}

// ---- Latest coach message ----------------------------------------------------------------------------------

export function CoachMessageCard() {
  const { text, space } = useTheme();
  const router = useRouter();
  const chat = useMessages();
  const coach = useCoachProfile();
  const preview = useMemo(() => (chat ? coachPreview(chat.items, chat.me) : null), [chat]);
  // No coach chat (no coach link): there is no Coach tab either.
  if (!chat) return null;

  const first = coach?.name?.trim().split(/\s+/)[0] || 'Your coach';
  const ago = preview ? agoText(preview.at, new Date()) : null;
  const line =
    preview?.text ??
    (chat.status === 'loading' ? 'Loading messages…' : chat.status === 'offline' ? 'Messages show when you’re online.' : `Say hi to ${first}`);
  const unread = unreadLabel(chat.unread);
  const label = [first, ago, line, unread].filter(Boolean).join('. ');

  return (
    <Pressable
      testID="today-coach"
      onPress={() => router.navigate(COACH_CHAT_HREF)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens your chat with your coach"
      style={({ pressed }) => [styles.row, styles.card, { borderRadius: radius.card, padding: space[4], gap: space[3] }, pressed && styles.pressed]}
    >
      <CoachAvatar name={coach?.name || 'Coach'} url={coach?.avatarUrl ?? null} size={44} />
      <View style={[styles.flex, { gap: space[1] / 2 }]}>
        <Text style={[text('sectionHeading'), styles.small]} numberOfLines={1}>
          {first}
          {ago ? <Text style={[text('caption'), styles.ago]}>{` · ${ago}`}</Text> : null}
        </Text>
        <Text style={text('body')} numberOfLines={2} testID="today-coach-preview">
          {line}
        </Text>
      </View>
      {chat.unread > 0 ? <View style={styles.dot} testID="today-coach-unread" /> : null}
    </Pressable>
  );
}

// ---- Goal, This week and Newest sticker: one card, three rows (TH2) ------------------------------------------

export function WeekAndSticker({ refreshKey }: { refreshKey: number }) {
  const { text, space, colors } = useTheme();
  const router = useRouter();
  const coach = useCoachProfile();
  const goal = coach?.goal ?? null;
  const coachFirst = coach?.name?.trim().split(/\s+/)[0] ?? null;
  const days = goal ? goalStripDays(goalCountdown(goal.targetDate, localToday())) : null;
  // The app's one source for these numbers (useProgressFacts), so Today, Progress and the Zoo book always agree. While
  // the latest workout is still syncing or being awarded it says "Updating…" instead of numbers that are about to change.
  const { facts, hub, album } = useProgressFacts(refreshKey);
  const updating = facts.updating;
  const tile = useMemo(() => (facts.week ? weekTile(facts.week) : null), [facts.week]);
  const newest = facts.stickers?.newest ?? null;
  const zooLabel = facts.stickers ? `Zoo ${facts.stickers.count} of ${STICKERS.length}` : '';
  const weekFraction = facts.week && facts.week.planned > 0 ? Math.min(1, facts.week.done / facts.week.planned) : null;
  const row = { paddingVertical: space[3], gap: space[3], minHeight: 56 };

  return (
    <View style={[styles.card, { paddingHorizontal: space[4], paddingVertical: space[1] }]}>
      {goal ? (
        <Pressable
          testID="today-goal"
          onPress={() => router.push(COACH_HREF)}
          accessibilityRole="button"
          accessibilityLabel={`Goal${coachFirst ? ` set by ${coachFirst}` : ''}: ${goal.goal}${days ? `, ${days}` : ''}`}
          accessibilityHint="Opens your coach"
          style={({ pressed }) => [styles.row, row, pressed && styles.pressed]}
        >
          <IconWell>
            <TrophyIcon color={colors.copperText} />
          </IconWell>
          <View style={styles.flex}>
            <Text style={[text('caption'), styles.mealsLine]}>{coachFirst ? `Goal · set by ${coachFirst}` : 'Goal'}</Text>
            <Text style={[text('sectionHeading'), styles.rowTitle]} numberOfLines={2}>
              {goal.goal}
            </Text>
          </View>
          {days ? <DaysTag days={days} /> : null}
        </Pressable>
      ) : null}
      <Pressable
        testID="today-week"
        onPress={() => router.navigate('/progress')}
        accessibilityRole="button"
        accessibilityLabel={updating ? 'This week: updating' : tile ? `This week: ${tile.big} ${tile.small}` : 'This week'}
        accessibilityHint="Opens Progress"
        style={({ pressed }) => [styles.row, row, goal && styles.divided, pressed && styles.pressed]}
      >
        <IconWell>
          <CalendarIcon color={colors.text} />
        </IconWell>
        <View style={[styles.flex, { gap: 2 }]}>
          <Text style={[text('caption'), styles.mealsLine]}>This week</Text>
          {updating ? (
            <Text style={[text('sectionHeading'), styles.rowTitle]} testID="today-week-updating">
              Updating…
            </Text>
          ) : tile ? (
            <>
              <Text style={[text('sectionHeading'), styles.rowTitle]} maxFontSizeMultiplier={1.4}>
                {`${tile.big} ${tile.small.split(' · ')[0] ?? ''}`.trim()}
              </Text>
              {weekFraction !== null ? (
                <View style={[styles.track, styles.weekTrack]}>
                  <View style={[styles.fill, { width: `${Math.round(weekFraction * 100)}%` }]} />
                </View>
              ) : null}
              {tile.small.includes(' · ') ? <Text style={[text('caption'), styles.mealsLine]}>{tile.small.split(' · ').slice(1).join(' · ')}</Text> : null}
            </>
          ) : hub.status === 'loading' ? (
            <ActivityIndicator color={colors.text} accessibilityLabel="Loading this week" style={styles.start} />
          ) : (
            <Text style={[text('caption'), styles.mealsLine]}>Shows when you’re online.</Text>
          )}
        </View>
      </Pressable>
      <Pressable
        testID="today-sticker"
        onPress={() => router.navigate(zooHref())}
        accessibilityRole="button"
        accessibilityLabel={updating ? 'Newest sticker: updating' : newest ? `Newest sticker: ${newest.name}${newest.shiny ? ', shiny' : ''}. ${zooLabel}` : 'Newest sticker: none yet'}
        accessibilityHint="Opens your zoo book"
        style={({ pressed }) => [styles.row, row, styles.divided, pressed && styles.pressed]}
      >
        {newest && !updating ? (
          <View style={styles.stickerBox}>
            <Sticker stickerKey={newest.key} size={STICKER} shiny={newest.shiny} variant="sm" />
          </View>
        ) : null}
        <View style={[styles.flex, { gap: 2 }]}>
          <Text style={[text('caption'), styles.mealsLine]}>Newest sticker</Text>
          {updating ? (
            <Text style={[text('sectionHeading'), styles.rowTitle]} testID="today-sticker-updating">
              Updating…
            </Text>
          ) : newest ? (
            <Text style={[text('sectionHeading'), styles.rowTitle]} numberOfLines={2} testID="today-sticker-name">
              {newest.name}
            </Text>
          ) : facts.stickers ? (
            <Text style={[text('sectionHeading'), styles.rowTitle]}>None yet</Text>
          ) : album.status === 'loading' ? (
            <ActivityIndicator color={colors.text} accessibilityLabel="Loading your stickers" style={styles.start} />
          ) : (
            <Text style={[text('caption'), styles.mealsLine]}>Shows when you’re online.</Text>
          )}
        </View>
        <ChevronRight color={colors.text} />
      </Pressable>
    </View>
  );
}

// ---- Community peek ----------------------------------------------------------------------------------------

export function CommunityPeek({ units, refreshKey }: { units: Units; refreshKey: number }) {
  const { text, space, colors } = useTheme();
  const router = useRouter();
  const me = useSession().session?.user.id ?? null;
  const { community, ready, removed, coaches, blocked, unread, reported } = useCommunity();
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
  // Still loading: the line's shape, so the page doesn't jump when it arrives.
  if (!ready || !community) {
    return (
      <View testID="today-community-loading" style={[styles.row, styles.card, styles.peek, { paddingHorizontal: space[4], gap: space[3] }]}>
        <PeopleIcon color={colors.text2} />
        <Text style={[text('sectionHeading'), styles.flex]}>Community</Text>
      </View>
    );
  }
  const badge = newCountLabel(unread);
  const line = headline ?? 'Community';

  return (
    <Pressable
      testID="today-community"
      onPress={() => router.navigate('/community')}
      accessibilityRole="button"
      accessibilityLabel={['Community', headline, badge].filter(Boolean).join('. ')}
      accessibilityHint="Opens the community"
      style={({ pressed }) => [styles.row, styles.card, styles.peek, { paddingHorizontal: space[4], gap: space[3] }, pressed && styles.pressed]}
    >
      <PeopleIcon color={colors.text2} />
      <Text style={[text('sectionHeading'), styles.flex]} numberOfLines={1} testID="today-community-line">
        {line}
      </Text>
      {badge ? (
        <View style={[styles.newTag, { paddingHorizontal: space[2.5] }]}>
          <Text style={[text('caption'), styles.newTagText]}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  column: { flexDirection: 'column' },
  top: { alignItems: 'flex-start' },
  stretch: { alignItems: 'stretch' },
  flex: { flex: 1, minWidth: 0 },
  start: { alignSelf: 'flex-start' },
  pressed: { opacity: pressedOpacity },
  ink: { color: palette.text },
  muted: { color: palette.text2 },
  copper: { color: palette.copperText },
  // Cards sit on the card colour: no border, no shadow (UI rules §2.8).
  card: { backgroundColor: palette.card, borderRadius: radius.card },
  plainHero: { backgroundColor: palette.card, borderRadius: HERO_RADIUS_LOCAL },
  // No fixed line height: it would clip the text at large Dynamic Type sizes.
  heroTitle: { fontSize: 30 },
  restTitle: { fontSize: 18 },
  restCard: { backgroundColor: palette.card },
  foodStack: { flexDirection: 'column', alignItems: 'flex-start' },
  wrap: { flexWrap: 'wrap' },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  heavy: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  small: { fontSize: 14 },
  onSuccess: { color: palette.onSuccess },
  doneTick: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.success, alignItems: 'center', justifyContent: 'center' },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: palette.fill, overflow: 'hidden', marginTop: 2 },
  progressFill: { height: '100%', backgroundColor: palette.meter },
  goalLabel: { color: palette.text2, fontFamily: fontFamilyFor('sans', 800), letterSpacing: 0.4 },
  meta: { color: palette.text2 },
  chip: { backgroundColor: palette.fill, borderRadius: radius.pill },
  chipText: { color: palette.text, fontSize: 13, fontFamily: fontFamilyFor('sans', 700) },
  quiet: { backgroundColor: palette.card },
  doneCard: { borderRadius: radius.card },
  clip: { overflow: 'hidden' },
  hairline: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.divider },
  divided: { borderTopWidth: 1, borderTopColor: palette.divider },
  upNextStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  upNextLabel: {
    fontFamily: fontFamilyFor('sans', 800),
    fontSize: typeScale.caption.size.phone,
    letterSpacing: typeScale.caption.size.phone * 0.06,
    textTransform: 'uppercase',
    color: palette.text2,
  },
  cardTitle: { fontSize: 17 },
  addMeal: { minHeight: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  barText: { fontSize: 14, color: palette.text },
  track: { height: 8, borderRadius: 4, backgroundColor: palette.fill, overflow: 'hidden' },
  weekTrack: { width: 150, marginTop: 4 },
  fill: { height: '100%', borderRadius: 4, backgroundColor: palette.meter },
  mealsLine: { color: palette.text2 },
  rowTitle: { fontSize: 16 },
  ago: { color: palette.text2 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.brand },
  well: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  daysTag: { minHeight: 26, borderRadius: 13, borderWidth: 1.5, borderColor: palette.brand, justifyContent: 'center' },
  daysText: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) },
  newTag: { minHeight: 26, borderRadius: 13, backgroundColor: palette.fill, justifyContent: 'center' },
  newTagText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  stickerBox: { width: STICKER, height: STICKER, alignItems: 'center', justifyContent: 'center' },
  smallButton: {
    minHeight: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peek: { minHeight: 56 },
});

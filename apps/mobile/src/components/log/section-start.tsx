// The "Start section" page and the workout overview. Both list exercises the same way: photo, name, the coach's
// targets in one line, ×N, and "⇄ or: X" when the coach added a substitute.
import { Fragment } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { Button, TextButton } from '@/components/ui';
import { BackButton, CloseButton } from '@/components/ui/nav-buttons';
import { logControls } from '@/lib/coach-watch';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import type { FlowSection, StartGroup, StartItem } from '@/lib/log-flow-model';
import { REFRESH_EXTRA_DARK } from '@/theme/dark-refresh';
import { overviewBar, overviewButton, overviewButtonText, overviewStage, overviewTrack, palette, pressedOpacity } from '@/theme/theme';
import { useLogLayout } from '@/lib/log-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { exerciseMark } from '@/lib/badge-style';
import { rowProgress } from '@/lib/overview-progress';
import { ExerciseThumb } from './exercise-thumb';

/**
 * Logger v2's overview extras (owner, 2 Dec 2026): tap a row to jump to that exercise, each row's progress ("2/3", a ✓
 * in its colour once all are ticked), and a "Now" tag on the exercise on screen. The classic logger passes none.
 */
export type OverviewJump = {
  onJump: (item: StartItem) => void;
  /** The log exercise on screen (its row says "Now"). */
  currentId: string | null;
};

function ItemRow({
  item,
  details,
  onInfo,
  jump,
  colourIndex,
}: {
  item: StartItem;
  details: Record<string, ExerciseDetail>;
  onInfo: (item: StartItem) => void;
  jump?: OverviewJump;
  /** A superset exercise's colour (its place in the superset); null elsewhere. */
  colourIndex?: number | null;
}) {
  const { text, space, radius } = useTheme();
  const substitute = item.substitute ? `. ${item.substitute.replace('or:', 'Or')}` : '';
  if (!jump) {
    return (
      <View
        testID={`start-item-${item.logExerciseId}`}
        accessible
        accessibilityLabel={`${item.name}, ${item.count.replace('×', '')} ${item.count === '×1' ? 'set' : 'sets'}: ${item.summary}${substitute}${item.done ? '. Done' : ''}`}
        accessibilityActions={[{ name: 'activate', label: 'Exercise info' }]}
        onAccessibilityAction={() => onInfo(item)}
        style={[styles.item, { gap: space[3] }]}
      >
        <ExerciseThumb name={item.name} detail={details[item.exerciseId]} testID={`start-thumb-${item.logExerciseId}`} onPress={() => onInfo(item)} />
        <View style={[styles.flex, { gap: space[1] / 2 }]}>
          <Text style={text('sectionHeading')}>{`${item.name}${item.done ? ' ✓' : ''}`}</Text>
          <Text style={text('caption')}>{item.summary}</Text>
          {item.substitute ? (
            <Text testID={`start-substitute-${item.logExerciseId}`} style={[text('caption'), styles.ink]}>
              {`⇄ ${item.substitute}`}
            </Text>
          ) : null}
        </View>
        <Text style={text('sectionHeading')}>{item.count}</Text>
      </View>
    );
  }
  // Logger v2: the whole row jumps there; the picture still opens How to (VoiceOver: the "Exercise info" action).
  const prog = rowProgress(item);
  const now = jump.currentId === item.logExerciseId;
  const colour = colourIndex !== null && colourIndex !== undefined ? palette[exerciseMark(colourIndex).token] : palette.successText;
  return (
    <Pressable
      testID={`start-item-${item.logExerciseId}`}
      onPress={() => jump.onJump(item)}
      accessibilityRole="button"
      accessibilityLabel={`Go to ${item.name}${now ? ', you are here' : ''}. ${prog.spoken}: ${item.summary}${substitute}`}
      accessibilityActions={[{ name: 'activate' }, { name: 'info', label: 'Exercise info' }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'info' ? onInfo(item) : jump.onJump(item))}
      style={({ pressed }) => [
        styles.item,
        { gap: space[3], borderRadius: radius.button, paddingLeft: space[2], marginLeft: -space[2] },
        pressed && { opacity: pressedOpacity },
      ]}
    >
      {now ? (
        <View
          testID="overview-now-bar"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[styles.nowBar, { backgroundColor: colour, top: space[1], bottom: space[1] }]}
        />
      ) : null}
      <ExerciseThumb name={item.name} detail={details[item.exerciseId]} testID={`start-thumb-${item.logExerciseId}`} onPress={() => onInfo(item)} />
      <View style={[styles.flex, { gap: space[1] / 2 }]}>
        <View style={[styles.nameRow, { gap: space[2] }]}>
          <Text style={[text('sectionHeading'), styles.flexShrink, prog.complete && styles.muted]}>{item.name}</Text>
          {now ? (
            <Text testID="overview-now" style={[text('caption'), styles.nowTag, { backgroundColor: colour, borderRadius: radius.pill, paddingHorizontal: space[2] }]}>
              Now
            </Text>
          ) : null}
        </View>
        <Text style={[text('caption'), prog.complete && styles.muted]}>{item.summary}</Text>
        {item.substitute ? (
          <Text testID={`start-substitute-${item.logExerciseId}`} style={[text('caption'), styles.ink]}>
            {`⇄ ${item.substitute}`}
          </Text>
        ) : null}
      </View>
      <Text testID={`overview-progress-${item.logExerciseId}`} style={[text('sectionHeading'), prog.complete ? { color: colour } : item.progress.started ? null : styles.soft]}>
        {prog.text}
      </Text>
    </Pressable>
  );
}

/** A section's exercises: supersets and pick-one groups framed, with "or" between the options. */
export function StartList({
  groups,
  details,
  onInfo,
  jump,
}: {
  groups: StartGroup[];
  details: Record<string, ExerciseDetail>;
  onInfo: (item: StartItem) => void;
  /** Logger v2's overview: rows jump, with progress (see OverviewJump). */
  jump?: OverviewJump;
}) {
  const { text, space, radius } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      {groups.map((g) =>
        g.kind === 'straight' ? (
          <ItemRow key={g.key} item={g.item} details={details} onInfo={onInfo} jump={jump} />
        ) : (
          <View key={g.key} style={[styles.group, { borderRadius: radius.card, padding: space[3], gap: space[2] }]}>
            {g.kind === 'superset' ? (
              <View testID="superset-rail" pointerEvents="none" style={[styles.rail, { backgroundColor: palette.brand, top: space[3], bottom: space[3] }]} />
            ) : null}
            {g.kind === 'superset' ? (
              <Text style={[text('caption'), styles.label]} accessibilityRole="header">
                {g.heading}
              </Text>
            ) : null}
            {g.items.map((item, i) => (
              <Fragment key={item.logExerciseId}>
                {g.kind === 'choice' && i > 0 ? (
                  <Text style={[text('caption'), styles.centre]} accessibilityElementsHidden importantForAccessibility="no">
                    or
                  </Text>
                ) : null}
                <ItemRow item={item} details={details} onInfo={onInfo} jump={jump} colourIndex={g.kind === 'superset' ? item.exerciseIndex : null} />
              </Fragment>
            ))}
          </View>
        ),
      )}
    </View>
  );
}

/** + Add exercise (at the end of the workout); dimmed with the reason under it once the session is full. */
function AddExerciseButton({ variant = 'primary', reason, onPress }: { variant?: 'primary' | 'secondary'; reason: string | null; onPress: () => void }) {
  const { text, space } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <Button variant={variant} title="+ Add exercise" testID="add-exercise" disabled={reason !== null} onPress={onPress} />
      {reason ? (
        <Text testID="add-exercise-reason" style={text('caption')}>
          {reason}
        </Text>
      ) : null}
    </View>
  );
}

/** "Section 2 of 4", the name, how much is in it, Start section, then the list. */
export function SectionStart({
  section,
  index,
  of,
  groups,
  details,
  started,
  onStart,
  onBack,
  onInfo,
  onAddExercise,
  addExerciseReason = null,
  readOnly = false,
}: {
  section: FlowSection;
  index: number;
  of: number;
  groups: StartGroup[];
  details: Record<string, ExerciseDetail>;
  /** Something in the section is ticked: the button says Continue. */
  started: boolean;
  onStart: () => void;
  onBack: () => void;
  onInfo: (item: StartItem) => void;
  onAddExercise: () => void;
  /** Why + Add exercise can't add one now (the session is full), or null. */
  addExerciseReason?: string | null;
  /** The coach logs this workout: no adding; Start only opens the pages to look. */
  readOnly?: boolean;
}) {
  const { text, space } = useTheme();
  const column = { maxWidth: useLogLayout().column };
  const insets = useSafeAreaInsets();
  const empty = section.pages.length === 0;
  const can = logControls(readOnly);
  return (
    <ScrollView testID="section-start" contentContainerStyle={[styles.content, { padding: space[4], paddingBottom: space[6] + insets.bottom }]}>
      <View style={[styles.column, column, { gap: space[4] }]}>
        <View style={styles.backRow}>
          <BackButton testID="section-back" accessibilityLabel="Back to workout" onPress={onBack} />
        </View>
        <View style={{ gap: space[1] }}>
          {of > 1 ? (
            <Text testID="section-place" style={text('caption')}>{`Section ${index + 1} of ${of}`}</Text>
          ) : null}
          <Text testID="section-title" style={[text('screenTitle'), styles.sans, styles.title]} accessibilityRole="header">
            {section.title}
          </Text>
          <Text testID="section-count" style={text('body')}>
            {section.countLine}
          </Text>
        </View>
        {empty ? (
          <View style={{ gap: space[3] }}>
            <Text style={text('body')}>{can.addExercise ? 'Add your first exercise to start logging.' : 'Nothing in this section yet.'}</Text>
            {can.addExercise ? <AddExerciseButton reason={addExerciseReason} onPress={onAddExercise} /> : null}
          </View>
        ) : (
          <>
            <Button
              title={readOnly ? 'View section' : started ? 'Continue section' : 'Start section'}
              testID="start-section"
              onPress={onStart}
            />
            <StartList groups={groups} details={details} onInfo={onInfo} />
          </>
        )}
      </View>
    </ScrollView>
  );
}

export type OverviewSection = { section: FlowSection; groups: StartGroup[] };

/**
 * Inside the log, from the header's "All exercises ▾": the whole workout, its sections (tap one to jump there), add,
 * finish (once a set is ticked) and discard. Start never comes here: it goes straight to the first set.
 */
export function WorkoutOverview({
  name,
  started,
  sections,
  equipment,
  details,
  onStart,
  onSection,
  onClose,
  onInfo,
  onAddExercise,
  addExerciseReason = null,
  onFinish,
  onDiscard,
  readOnly = false,
  jump,
  progress,
}: {
  name: string;
  /** A set is ticked: the button says Continue. */
  started: boolean;
  sections: OverviewSection[];
  equipment: string[];
  details: Record<string, ExerciseDetail>;
  onStart: () => void;
  onSection: (index: number) => void;
  onClose: () => void;
  onInfo: (item: StartItem) => void;
  onAddExercise: () => void;
  /** Why + Add exercise can't add one now (the session is full), or null. */
  addExerciseReason?: string | null;
  onFinish: () => void;
  onDiscard: () => void;
  /** The coach logs this workout: no add, finish or discard; the button only opens the pages to look. */
  readOnly?: boolean;
  /** Logger v2: rows jump to their exercise and show progress (the classic logger passes none). */
  jump?: OverviewJump;
  /** Logger v2: "9 of 27 sets done" and a thin bar under the name (shared workoutSetProgress, as the footer). */
  progress?: { done: number; total: number };
}) {
  const { text, space, radius, darkRefresh } = useTheme();
  const column = { maxWidth: useLogLayout().column };
  const insets = useSafeAreaInsets();
  const can = logControls(readOnly);
  const fraction = progress && progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
  return (
    <ScrollView testID="workout-overview" contentContainerStyle={{ paddingBottom: space[6] + insets.bottom }}>
      <View style={[styles.hero, darkRefresh && styles.heroEdge, { paddingTop: insets.top + space[2], padding: space[4], gap: space[2] }]}>
        <View style={[styles.column, column, { gap: space[2] }]}>
          <CloseButton testID="overview-close" accessibilityLabel="Back to your sets" onPress={onClose} />
          <Text style={[text('caption'), styles.onInk]}>{readOnly ? 'Logged by your coach' : started ? 'Workout in progress' : 'Today’s workout'}</Text>
          <Text testID="overview-name" style={[text('screenTitle'), styles.sans, styles.onInk, styles.title]} accessibilityRole="header">
            {name}
          </Text>
          {progress ? (
            <View
              testID="overview-progress"
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={`${progress.done} of ${progress.total} sets done`}
              accessibilityValue={{ min: 0, max: progress.total, now: progress.done }}
              style={{ gap: space[1] }}
            >
              <View style={[styles.track, darkRefresh && styles.trackSolid, { borderRadius: radius.pill }]}>
                <View style={[styles.trackFill, { width: `${fraction * 100}%`, borderRadius: radius.pill }]} />
              </View>
              <Text testID="overview-progress-label" style={[text('caption'), styles.onInk]}>
                {`${progress.done} of ${progress.total} sets done`}
              </Text>
            </View>
          ) : null}
          <View style={[styles.heroButton, { borderRadius: radius.pill, marginTop: space[2] }]}>
            <Pressable
              testID="start-workout"
              onPress={onStart}
              accessibilityRole="button"
              style={({ pressed }) => [styles.startPill, { borderRadius: radius.pill, paddingHorizontal: space[6] }, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('button'), styles.startLabel]}>{readOnly ? 'View sets' : 'Back to your sets'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
      <View style={[styles.column, column, { padding: space[4], gap: space[4] }]}>
        {equipment.length > 0 ? (
          <View testID="overview-equipment" style={[styles.chips, { gap: space[2] }]} accessibilityLabel={`Equipment: ${equipment.join(', ')}`}>
            {equipment.map((e) => (
              <Text key={e} style={[text('caption'), styles.chip, styles.ink, { borderRadius: radius.pill, paddingHorizontal: space[3], paddingVertical: space[1] }]}>
                {e}
              </Text>
            ))}
          </View>
        ) : null}
        {sections.map(({ section, groups }, i) => (
          <View key={section.key} style={{ gap: space[2] }}>
            <Pressable
              testID={`overview-section-${i}`}
              onPress={() => onSection(i)}
              accessibilityRole="button"
              accessibilityLabel={`${section.title}, ${section.countLine}${section.done ? ', done' : ''}. Opens the section.`}
              style={({ pressed }) => [styles.sectionHead, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('sectionHeading'), styles.flex]}>{`${section.title}${section.done ? ' ✓' : ''}`}</Text>
              <Text style={text('sectionHeading')}>›</Text>
            </Pressable>
            {groups.length > 0 ? <StartList groups={groups} details={details} onInfo={onInfo} jump={jump} /> : null}
          </View>
        ))}
        {can.addExercise ? <AddExerciseButton variant="secondary" reason={addExerciseReason} onPress={onAddExercise} /> : null}
        {/* Finish only once something is logged: never a big Finish before the first set. */}
        {can.finish && started ? <Button title="Finish workout" testID="finish-workout" ph-label="log_finish_workout" onPress={onFinish} /> : null}
        {can.discard ? <TextButton testID="discard-workout" title="Discard workout" onPress={onDiscard} /> : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center' },
  // Its maxWidth comes from the layout (480 on a phone, 720 on iPad).
  column: { width: '100%', alignSelf: 'center' },
  backRow: { alignItems: 'flex-start' },
  iconButton: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'flex-start', justifyContent: 'center' },
  // The logger stays in Bricolage (PO, 2026-11-23).
  sans: { fontFamily: fontFamilyFor('sans', 800), letterSpacing: -0.3 },
  title: { fontSize: 30, lineHeight: 36 },
  item: { flexDirection: 'row', alignItems: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  flexShrink: { flexShrink: 1 },
  muted: { color: palette.text2 },
  soft: { color: palette.text2 },
  // The exercise on screen: a left accent in its colour (the superset's), and a small "Now" tag.
  // A straight bar (its own small radius), not a left border on the rounded row, which drew as a curved bracket.
  nowBar: { position: 'absolute', left: 0, width: 3, borderRadius: 1.5 },
  nowTag: { color: palette.onExercise, fontFamily: fontFamilyFor('sans', 700), overflow: 'hidden' },
  // The overview's progress: a thin bar on the dark stage.
  // The dark refresh: the copper mark on a solid track (overviewBar / overviewTrack).
  track: { height: 4, backgroundColor: overviewTrack, overflow: 'hidden', opacity: 0.9 },
  trackSolid: { opacity: 1 },
  trackFill: { height: 4, backgroundColor: overviewBar },
  flex: { flex: 1 },
  group: { backgroundColor: palette.surface },
  rail: { position: 'absolute', left: 0, width: 3, borderRadius: 2 },
  label: { letterSpacing: 0.8 },
  centre: { textAlign: 'center' },
  ink: { color: palette.ink },
  onInk: { color: palette.brandDot },
  // The start screen's stage stays dark in both themes.
  // The dark refresh: the elevated charcoal with a copper hairline under it (overviewStage).
  hero: { backgroundColor: overviewStage },
  heroEdge: { borderBottomWidth: 1, borderBottomColor: REFRESH_EXTRA_DARK.copperEdge },
  heroButton: { alignSelf: 'flex-start' },
  // The dark refresh: button copper with its light label (overviewButton / overviewButtonText).
  startPill: { minHeight: tapTarget.logging, justifyContent: 'center', backgroundColor: overviewButton },
  // The pill is ivory in both themes, so its label is the fixed near-black (palette.ink flips light in Dark).
  startLabel: { color: overviewButtonText },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { backgroundColor: palette.surface, overflow: 'hidden' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.min },
});

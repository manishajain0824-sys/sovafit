import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  FOOD_NOTE_KEYS,
  FOOD_NOTE_LABELS,
  WEEKNIGHT_MINUTES,
  WEEKNIGHT_MINUTES_LABELS,
  addFoodNoteOwn,
  blockedEnjoyChips,
  foodNotesDirty,
  normaliseFoodNotes,
  removeFoodNoteOwn,
  toggleFoodNoteChip,
  type FoodNoteChipRow,
  type FoodNoteOwnRow,
  type FoodNotes,
} from '@caltracker/shared';
import { AddOwn, NoteCard, NoteChip, NoteSegment, noteStyles } from '@/components/food/food-note-parts';
import { FoodSkeleton } from '@/components/food/food-ui';
import { font, foodText } from '@/components/food/food-type';
import { ErrorText, Screen, Toast } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { FOOD_NOTES_CLEAR_FAILED, FoodNotesError, clearMyFoodNotes, fetchMyFoodNotes, saveMyFoodNotes } from '@/lib/food-notes-api';
import { commitPendingOwn, foodNotesButton, foodNotesCopy, hasPendingOwn, ownItemProblem, startingFoodNotes, type PendingOwn } from '@/lib/food-notes-screen';
import { useDiscardGuard } from '@/lib/use-discard-guard';
import { useFood } from '@/lib/use-food';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const OWN_FIELD = { diet: 'dietOwn', cannotEat: 'cannotEatOwn', leaveOut: 'leaveOutOwn' } as const;

type Load = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; saved: FoodNotes | null };

/**
 * Food notes (nutrition screen 4, mockup v17): six short optional rows the client fills in once, so every plan the
 * coach builds starts from them. Saved only through save_my_food_notes; the coach reads them and decides (no plan is
 * ever changed automatically). A diet or can't-eat chip turns off the matching "enjoy" chips with a reason (shared rule).
 */
export default function FoodNotesScreen() {
  const { bigLabel } = useTheme();
  const { session, workspace } = useSession();
  const food = useFood();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const copy = useMemo(() => foodNotesCopy(food?.coachName ?? null), [food?.coachName]);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [notes, setNotes] = useState<FoodNotes>(() => startingFoodNotes(null));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; offline: boolean; clear?: boolean } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const edited = useRef(false);
  const [pending, setPending] = useState<PendingOwn>({});

  const saved = load.state === 'ready' ? load.saved : null;
  const baseline = useMemo(() => startingFoodNotes(saved), [saved]);
  const dirty = load.state === 'ready' && (foodNotesDirty(baseline, notes) || hasPendingOwn(pending));
  useDiscardGuard(dirty && !busy);

  const reload = useCallback(() => {
    if (!me || !workspaceId) return () => undefined;
    let alive = true;
    fetchMyFoodNotes(me, workspaceId).then(
      (s) => {
        if (!alive) return;
        setLoad({ state: 'ready', saved: s });
        // Two devices: the last save wins; reload on focus, but never over what is being typed here.
        if (!edited.current) setNotes(startingFoodNotes(s));
      },
      (e: unknown) => alive && setLoad({ state: 'failed', message: e instanceof Error ? e.message : "Couldn't load your food notes." }),
    );
    return () => {
      alive = false;
    };
  }, [me, workspaceId]);
  useFocusEffect(reload);

  const change = (next: FoodNotes) => {
    edited.current = true;
    setNotes(next);
    if (problem) setProblem(null);
  };
  const blocked = blockedEnjoyChips(notes);
  const button = foodNotesButton({ firstTime: saved === null, dirty, busy, copy });

  // The client can always delete their own notes (clear_my_food_notes), after a confirm; the screen then starts over.
  function askClear() {
    if (!workspaceId || busy) return;
    Alert.alert(copy.clearTitle, copy.clearBody, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          setProblem(null);
          clearMyFoodNotes(workspaceId).then(
            () => {
              edited.current = false;
              setNotes(startingFoodNotes(null));
              setLoad({ state: 'ready', saved: null });
              setBusy(false);
              setToast(copy.cleared);
            },
            (e: unknown) => {
              setBusy(false);
              setProblem({ text: e instanceof Error ? e.message : FOOD_NOTES_CLEAR_FAILED, offline: e instanceof FoodNotesError && e.kind === 'offline', clear: true });
            },
          );
        },
      },
    ]);
  }

  function send() {
    if (!workspaceId || !button.enabled) return;
    const added = commitPendingOwn(notes, pending);
    if (added.error) {
      setProblem({ text: added.error.text, offline: false });
      return;
    }
    const clean = normaliseFoodNotes(added.notes);
    setBusy(true);
    setProblem(null);
    saveMyFoodNotes(workspaceId, clean).then(
      () => {
        edited.current = false;
        setPending({});
        setNotes(clean);
        setLoad({ state: 'ready', saved: clean });
        setBusy(false);
        setToast(saved === null ? copy.sent : 'Changes saved');
      },
      (e: unknown) => {
        setBusy(false);
        setProblem({ text: e instanceof Error ? e.message : "Couldn't send your food notes. Please try again.", offline: e instanceof FoodNotesError && e.kind === 'offline' });
      },
    );
  }

  const chips = <R extends FoodNoteChipRow>(row: R, a11y: string) =>
    (FOOD_NOTE_KEYS[row] as readonly FoodNotes[R][number][]).map((k) => {
      const reason = row === 'likeProteins' ? blocked.get(k as FoodNotes['likeProteins'][number]) : undefined;
      const label = (FOOD_NOTE_LABELS[row] as Record<string, string>)[k];
      return (
        <NoteChip
          key={k}
          label={label}
          selected={(notes[row] as readonly string[]).includes(k) && reason === undefined}
          disabledReason={reason}
          hint={a11y}
          onPress={() => change(toggleFoodNoteChip(notes, row, k))}
          testID={`food-notes-${row}-${k}`}
        />
      );
    });

  const own = (row: FoodNoteOwnRow, addLabel: string, a11y: string) => (
    <>
      {notes[OWN_FIELD[row]].map((item) => (
        <NoteChip key={`own-${item}`} label={item} selected hint="Typed by you. Tap to remove." onPress={() => change(removeFoodNoteOwn(notes, row, item))} testID={`food-notes-${row}-own-${item}`} />
      ))}
      <AddOwn
        label={addLabel}
        a11yRow={a11y}
        testID={`food-notes-${row}-add`}
        onTyped={(t) => setPending((p) => ({ ...p, [row]: t }))}
        onAdd={(typed) => {
          const r = addFoodNoteOwn(notes, row, typed);
          if (r.error) return ownItemProblem(r.error);
          change(r.notes);
          return null;
        }}
      />
    </>
  );

  const reasons = [...new Set(blocked.values())];

  return (
    <Screen
      toast={<Toast message={toast} onHide={() => setToast(null)} testID="food-notes-toast" />}
    >
      <View style={styles.body}>
        <View style={styles.header}>
          <BackButton testID="food-notes-back" fallback="/food" />
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" testID="food-notes-title">
            Food notes
          </Text>
        </View>
        <Text style={[font(500, 15), foodText.muted]} testID="food-notes-intro">
          {copy.intro}
        </Text>

        {load.state === 'loading' ? <FoodSkeleton rows={6} testID="food-notes-loading" /> : null}
        {load.state === 'failed' ? (
          <View style={styles.failed}>
            <ErrorText testID="food-notes-load-failed" code="food_notes_load_failed">
              {load.message}
            </ErrorText>
            <Pressable
              onPress={() => {
                setLoad({ state: 'loading' });
                reload();
              }}
              accessibilityRole="button"
              testID="food-notes-retry"
              style={({ pressed }) => [styles.retry, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={font(800, 15)}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {load.state === 'ready' ? (
          <>
            <Section title="Your diet">
              {chips('diet', 'Your diet')}
              {own('diet', '+ Add your own', 'your diet')}
            </Section>
            <Section title="Anything you can't eat?">
              {chips('cannotEat', "Can't eat")}
              {own('cannotEat', '+ Other', "can't eat")}
            </Section>
            <Section title="Foods you'd rather leave out">
              {chips('leaveOut', 'Leave out')}
              {own('leaveOut', '+ Add your own', 'leave out')}
            </Section>
            <Section title="Proteins you enjoy" note={reasons.length > 0 ? reasons.join(' · ') : null}>
              {chips('likeProteins', 'Proteins you enjoy')}
            </Section>
            <Section title="Meals you enjoy">{chips('likeMeals', 'Meals you enjoy')}</Section>
            <Text style={[font(700, 16), styles.sec]} accessibilityRole="header">
              Time to cook on a weeknight
            </Text>
            <NoteSegment
              label="Time to cook on a weeknight"
              options={WEEKNIGHT_MINUTES.map((m) => ({ value: m, label: WEEKNIGHT_MINUTES_LABELS[m] }))}
              value={notes.weeknightMinutes}
              onChange={(m) => change(toggleFoodNoteChip(notes, 'weeknightMinutes', m))}
              testIDPrefix="food-notes-time"
            />
            <NoteCard testID="food-notes-footnote">{copy.footnote}</NoteCard>
            {saved !== null ? (
              <Pressable
                onPress={askClear}
                disabled={busy}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                accessibilityHint="Asks first, then deletes your food notes"
                testID="food-notes-clear"
                ph-label="food_notes_clear"
                style={({ pressed }) => [styles.clear, pressed && { opacity: pressedOpacity }]}
              >
                <Text style={[font(700, 14), foodText.muted, styles.underline]}>{copy.clear}</Text>
              </Pressable>
            ) : null}
            <View style={styles.footer}>
              {problem ? (
                <ErrorText testID="food-notes-problem" code={problem.offline ? 'network_offline' : problem.clear ? 'food_notes_clear_failed' : 'food_notes_save_failed'}>
                  {problem.text}
                </ErrorText>
              ) : null}
              {button.reason ? (
                <Text style={[font(700, 13), foodText.muted, styles.centre]} testID="food-notes-why-off">
                  {button.reason}
                </Text>
              ) : null}
              <Pressable
                onPress={send}
                disabled={!button.enabled}
                accessibilityRole="button"
                accessibilityLabel={button.label}
                accessibilityState={{ disabled: !button.enabled, busy }}
                testID="food-notes-send"
                ph-label="food_notes_send"
                style={({ pressed }) => [styles.send, !button.enabled && styles.off, pressed && { opacity: pressedOpacity }]}
              >
                <Text style={[font(800, 16), styles.onPrimary, bigLabel()]}>{button.label}</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    </Screen>
  );
}

function Section({ title, note, children }: { title: string; note?: string | null; children: React.ReactNode }) {
  return (
    <>
      <Text style={[font(700, 16), styles.sec]} accessibilityRole="header">
        {title}
      </Text>
      <View style={noteStyles.chips}>{children}</View>
      {note ? (
        <Text style={[font(700, 13), foodText.muted]} testID="food-notes-off-reason">
          {note}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // Mockup v18 .body: 12 pt between blocks (Screen's own column gap is wider), 8 more above each section title.
  body: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  sec: { marginTop: 8 },
  centre: { textAlign: 'center' },
  clear: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  underline: { textDecorationLine: 'underline' },
  failed: { gap: 8, alignItems: 'flex-start' },
  retry: { minHeight: 44, paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, justifyContent: 'center' },
  footer: { paddingTop: 8, gap: 8 },
  send: { minHeight: 48, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.5 },
  onPrimary: { color: palette.onPrimary },
});

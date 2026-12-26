import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import {
  EQUIPMENT_CHIPS,
  MUSCLE_CHIPS,
  trackingTypeLabel,
  searchExercises,
  type ExerciseIndexRow,
  type ExercisePick,
  type SearchFilters,
  ownExerciseImages,
} from '@caltracker/shared';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import { ErrorText, TextField } from '@/components/ui';
import { useReduceMotion } from '@/components/ui/button';
import { CloseButton } from '@/components/ui/nav-buttons';
import type { CoachPicture } from '@/lib/coach-pictures';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useCoachPictures } from '@/lib/use-exercise-details';
import { useSession } from '@/lib/session';
import { loadExerciseIndexCached, loadRecentExerciseIds } from '@/lib/exercise-index-api';
import type { LoadedExerciseIndex } from '@/lib/exercise-index';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { contentMaxWidth, palette, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { chipStyle } from '@/components/ui/painter-style';
import { sheetOptionStyle } from '@/components/ui/painter-logger';
import { track } from '@/lib/analytics/client';
import { RemoveExerciseButton } from './log-sheets';
import type { ShownError } from '@/lib/error-shown';

const NO_FILTERS: SearchFilters = { muscles: [], equipment: [], customOnly: false };
const NO_FAVOURITES: ReadonlySet<string> = new Set();
const MAX_SHOWN = 50;
/** Above this text size the title, search box and filters scroll with the results: fixed, they left the list no room. */
const SCROLL_ALL_ABOVE = 1.3;
/** The pinned "Remove exercise" stops growing here, so it stays on one line. */
const REMOVE_MAX_SCALE = 1.3;

const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** The thumbnail wants an exercise detail; a library row has the photo, muscles and equipment already. */
const detailOf = (r: ExerciseIndexRow, coachPictures?: CoachPicture[]): ExerciseDetail => ({
  id: r.id,
  name: r.name,
  imagePaths: ownExerciseImages([r.imagePath]),
  primaryMuscles: r.primaryMuscles,
  secondaryMuscles: r.secondaryMuscles,
  equipment: r.equipment,
  instructions: [],
  videoUrl: null,
  ...(coachPictures ? { coachPictures } : {}),
});

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { text, space, radius, scheme } = useTheme();
  return (
    <Pressable
      testID={`chip-${label}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} filter`}
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        chipStyle(active, scheme).box,
        { minHeight: tapTarget.min, borderRadius: radius.input, paddingHorizontal: space[3] },
      ]}
    >
      {/* Painter G1: the kit chip (selected = tint + edge); the text token passes AA on both. */}
      <Text style={[text('caption'), { color: chipStyle(active, scheme).text.color }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Search the exercise library (built-in plus the coach's own) and pick one. The library is kept on the phone, so
 * this works offline; shorthand like "db incline" finds "Dumbbell Incline Bench Press". With nothing typed it
 * lists the client's recent exercises first, then the popular ones (Bench Press, Squat...), then the rest A to Z.
 */
export function ExercisePicker({
  title,
  subtitle,
  visible,
  onPick,
  onClose,
  remove = null,
  note = null,
  excludeId,
}: {
  title: string;
  /** Under the title: where an added exercise goes ("For this session only, after Bench Press. …"). */
  subtitle?: string;
  visible: boolean;
  onPick: (ex: ExercisePick) => void;
  onClose: () => void;
  /** Swapping: "Remove exercise" under the list; null hides it. */
  remove?: (() => void) | null;
  /** Swapping a superset exercise: "Note for Luca" above Remove; null hides it. */
  note?: { label: string; onPress: () => void } | null;
  /** Swapping: the exercise being swapped, left out of the list. */
  excludeId?: string;
}) {
  const { text, space, radius, sheetTitle, scheme } = useTheme();
  const scrollAll = useWindowDimensions().fontScale > SCROLL_ALL_ABOVE;
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS);
  const [data, setData] = useState<LoadedExerciseIndex | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [error, setError] = useState<ShownError | null>(null);
  // The coach's own small pictures for this workspace's exercises, loaded only while the list is open.
  const { session, workspace } = useSession();
  const coachPictures = useCoachPictures(session?.user.id ?? null, workspace?.workspaceId ?? null, visible ? null : [], true);

  // At large text, typing brings the search box to the top of the sheet, so the first result shows above the keyboard.
  const list = useRef<FlatList<ReturnType<typeof searchExercises>[number]>>(null);
  const calm = useReduceMotion();
  const search = useRef({ focused: false, y: 0, height: 0, box: 0 });
  const toSearchBox = () => {
    const { focused, y, height, box } = search.current;
    // The box is the last part of the field, under its label.
    if (scrollAll && focused && box > 0) list.current?.scrollToOffset({ offset: Math.max(0, y + height - box), animated: !calm });
  };
  const toSearchBoxNow = useRef(toSearchBox);
  toSearchBoxNow.current = toSearchBox;
  // The list can only scroll that far once the keyboard has made its room and the results have changed.
  useEffect(() => {
    if (!visible || !scrollAll) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => toSearchBoxNow.current());
    return () => shown.remove();
  }, [visible, scrollAll]);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setFilters(NO_FILTERS);
      setError(null);
      return;
    }
    let stale = false;
    setError(null);
    loadExerciseIndexCached((next) => {
      if (!stale) setData(next);
    })
      .then((d) => {
        if (!stale) setData(d);
      })
      .catch(() => {
        if (!stale) setError({ code: 'exercises_load_failed', text: 'Couldn’t load exercises. Check your connection and try again.' });
      });
    loadRecentExerciseIds()
      .then((ids) => {
        if (!stale) setRecent(ids);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [visible]);

  const index = data?.index ?? null;
  const boosts = useMemo(() => ({ favourites: NO_FAVOURITES, recent }), [recent]);
  const hits = useMemo(
    () => (index ? searchExercises(index, query, filters, boosts).filter((h) => h.row.id !== excludeId).slice(0, MAX_SHOWN) : []),
    [index, query, filters, boosts, excludeId],
  );
  useEffect(() => toSearchBoxNow.current(), [query]);
  // A search that finds nothing tells us which exercises to add or rename. Wait until typing settles.
  const noHits = index !== null && hits.length === 0;
  useEffect(() => {
    const q = query.trim();
    if (!noHits || q.length < 3) return;
    const timer = setTimeout(() => track('exercise_search_no_results', { query: q }), 1500);
    return () => clearTimeout(timer);
  }, [noHits, query]);
  const recentSet = useMemo(() => new Set(recent), [recent]);
  const loading = index === null && !error;
  const pick = (r: ExerciseIndexRow) =>
    onPick({
      id: r.id,
      name: r.name,
      trackingType: r.trackingType,
      equipment: r.equipment,
      ...(r.defaultRows !== undefined ? { defaultRows: r.defaultRows } : {}),
      ...(r.perSide !== undefined ? { perSide: r.perSide } : {}),
    });

  const top = (
    <>
      <View style={styles.headerRow}>
        <Text style={[text('screenTitle'), sheetTitle(), styles.fill]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {title}
        </Text>
        <CloseButton testID="picker-close" onPress={onClose} />
      </View>
      {subtitle ? (
        <Text testID="picker-subtitle" style={[text('body'), styles.soft]}>
          {subtitle}
        </Text>
      ) : null}
      <View
        onLayout={(e) => {
          search.current.y = e.nativeEvent.layout.y;
          search.current.height = e.nativeEvent.layout.height;
        }}
      >
        <TextField
          label="Search exercises"
          testID="exercise-search"
          value={query}
          onChangeText={setQuery}
          onLayout={(e) => {
            search.current.box = e.nativeEvent.layout.height;
          }}
          onFocus={() => {
            search.current.focused = true;
            toSearchBox();
          }}
          onBlur={() => {
            search.current.focused = false;
          }}
          // Swapping: no keypad at first, so Remove exercise at the bottom stays in view.
          autoFocus={!remove}
          autoCorrect={false}
          returnKeyType="search"
          placeholder="Squat, push-up, row…"
        />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.chipRow}
        contentContainerStyle={{ gap: space[2], alignItems: 'center' }}
        accessibilityLabel="Filters"
      >
        {MUSCLE_CHIPS.map((m) => (
          <Chip
            key={m}
            label={m}
            active={filters.muscles.includes(m)}
            onPress={() => setFilters((f) => ({ ...f, muscles: toggle(f.muscles, m) }))}
          />
        ))}
        {EQUIPMENT_CHIPS.map((q) => (
          <Chip
            key={q}
            label={q}
            active={filters.equipment.includes(q)}
            onPress={() => setFilters((f) => ({ ...f, equipment: toggle(f.equipment, q) }))}
          />
        ))}
      </ScrollView>
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
      {data?.refreshFailed ? <Text style={text('caption')}>Using saved library</Text> : null}
      {loading ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {index && hits.length === 0 ? <Text style={text('body')}>No exercises match.</Text> : null}
    </>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <View style={[styles.fill, styles.column, { padding: space[4], gap: space[3] }]}>
          {scrollAll ? null : top}
          <FlatList
            ref={list}
            data={hits}
            keyExtractor={(h) => h.row.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: space[2] }}
            ListHeaderComponent={scrollAll ? <View style={{ gap: space[3], paddingBottom: space[1] }}>{top}</View> : undefined}
            // The keyboard covers most of a small phone: the last results must still scroll clear of it.
            automaticallyAdjustKeyboardInsets={scrollAll}
            renderItem={({ item, index: i }) => (
              <Pressable
                testID={`exercise-result-${i}`}
                onPress={() => pick(item.row)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.result,
                  sheetOptionStyle(false, scheme).box,
                  { borderRadius: radius.input, paddingHorizontal: space[3.5], paddingVertical: space[2.5], gap: space[3] },
                  pressed && styles.pressed,
                ]}
              >
                <ExerciseThumb
                  name={item.row.name}
                  detail={detailOf(item.row, coachPictures[item.row.id])}
                  testID={`exercise-result-thumb-${i}`}
                  onPress={() => pick(item.row)}
                />
                <View style={styles.fill0}>
                  <Text style={text('sectionHeading')}>{item.row.name}</Text>
                  <Text style={text('caption')}>
                    {trackingTypeLabel(item.row.trackingType)}
                    {query.trim() === '' && recentSet.has(item.row.id) ? ' · Recent' : ''}
                  </Text>
                </View>
              </Pressable>
            )}
          />
          {remove ? <RemoveExerciseButton onPress={remove} note={note} maxScale={REMOVE_MAX_SCALE} /> : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  fill0: { flex: 1 },
  chipRow: { flexGrow: 0, minHeight: tapTarget.min },
  chip: { justifyContent: 'center' },
  result: { minHeight: tapTarget.min, flexDirection: 'row', alignItems: 'center' },
  pressed: { backgroundColor: palette.border },
  soft: { color: palette.text2 },
});

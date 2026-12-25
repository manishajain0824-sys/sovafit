import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { CloseButton } from '@/components/ui/nav-buttons';
import type { CoachPictureUrls } from '@/lib/coach-pictures';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useCoachPictures } from '@/lib/use-exercise-details';
import { useSession } from '@/lib/session';
import { loadExerciseIndexCached, loadRecentExerciseIds } from '@/lib/exercise-index-api';
import type { LoadedExerciseIndex } from '@/lib/exercise-index';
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

const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** The thumbnail wants an exercise detail; a library row has the photo, muscles and equipment already. */
const detailOf = (r: ExerciseIndexRow, coachPictures?: CoachPictureUrls[]): ExerciseDetail => ({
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
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS);
  const [data, setData] = useState<LoadedExerciseIndex | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [error, setError] = useState<ShownError | null>(null);
  // The coach's own small pictures for this workspace's exercises, loaded only while the list is open.
  const { session, workspace } = useSession();
  const coachPictures = useCoachPictures(session?.user.id ?? null, workspace?.workspaceId ?? null, visible ? null : [], true);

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

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <View style={[styles.fill, styles.column, { padding: space[4], gap: space[3] }]}>
          <View style={styles.headerRow}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.fill]} accessibilityRole="header">
              {title}
            </Text>
            <CloseButton testID="picker-close" onPress={onClose} />
          </View>
          {subtitle ? (
            <Text testID="picker-subtitle" style={[text('body'), styles.soft]}>
              {subtitle}
            </Text>
          ) : null}
          <TextField
            label="Search exercises"
            testID="exercise-search"
            value={query}
            onChangeText={setQuery}
            // Swapping: no keypad at first, so Remove exercise at the bottom stays in view.
            autoFocus={!remove}
            autoCorrect={false}
            returnKeyType="search"
            placeholder="Squat, push-up, row…"
          />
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
          <FlatList
            data={hits}
            keyExtractor={(h) => h.row.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: space[2] }}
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
          {remove ? <RemoveExerciseButton onPress={remove} note={note} /> : null}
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

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { foodErrorMessage, type FoodHit, type LoggableFood } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { SearchIcon } from '@/components/food/icons';
import { ErrorText } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { FoodCallError, fetchMyFoods, fetchRecentFoods, searchFoods } from '@/lib/food-items-api';
import { setPickedFood } from '@/lib/food-pick';
import { useSession } from '@/lib/session';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

const SEARCH_DELAY_MS = 450;
/** A search still loading after this long says so (the server gives up after 8 s). */
const SLOW_AFTER_MS = 3000;

const SEARCH_FAILED = "Couldn't search foods. Please try again.";
const SEARCH_BUSY = 'Lots of people searching. Try again in a minute.';
const SEARCH_SLOW = 'The food database is slow. Try again.';
const errorText = (e: unknown) => {
  if (e instanceof FoodCallError && !e.offline) {
    if (e.code === 'food_search_busy' || e.code === '429') return SEARCH_BUSY;
    if (e.code === 'upstream_unavailable' || e.code === '502' || e.code === '504') return SEARCH_SLOW;
  }
  const m = foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline);
  return m.startsWith("Couldn't save") ? SEARCH_FAILED : m;
};
const macroLine = (kcal: number, p: number, c: number, f: number) => `${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} per 100 g`;

/**
 * Add food: a big search box (USDA by name), then the client's Recents (most recent first) and My foods (own foods and
 * the coach's pantry). Tapping a row opens its detail; "Create a food" makes a custom one. Needs a signal; offline the
 * lists say so instead of looking empty.
 */
export default function SearchFoodScreen() {
  const router = useRouter();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ day?: string }>();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  const [query, setQuery] = useState('');
  const term = query.trim();
  const searching = term.length >= 2;

  const [mine, setMine] = useState<LoggableFood[] | null>(null);
  const [recent, setRecent] = useState<LoggableFood[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const loadLists = useCallback(() => {
    if (!me || !workspaceId) return;
    setListError(null);
    void Promise.all([fetchMyFoods(workspaceId), fetchRecentFoods(me, workspaceId)]).then(
      ([m, r]) => {
        setMine(m);
        setRecent(r);
      },
      (e: unknown) => {
        setMine((v) => v ?? []);
        setRecent((v) => v ?? []);
        setListError(errorText(e));
      },
    );
  }, [me, workspaceId]);
  // Again whenever the screen comes back (a food was just created).
  useFocusEffect(loadLists);

  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!searching) {
      setHits(null);
      setSearchError(null);
      return;
    }
    let alive = true;
    setHits(null);
    setSearchError(null);
    setSlow(false);
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => {
      slowTimer = setTimeout(() => alive && setSlow(true), SLOW_AFTER_MS);
      searchFoods(term).then(
        (h) => alive && setHits(h),
        (e: unknown) => alive && setSearchError(errorText(e)),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(slowTimer);
    };
  }, [term, searching, tick]);

  const lower = term.toLowerCase();
  const matchMine = useMemo(() => (mine ?? []).filter((f) => !searching || f.snapshot.name.toLowerCase().includes(lower)), [mine, searching, lower]);
  const matchRecent = useMemo(() => (recent ?? []).filter((f) => !searching || f.snapshot.name.toLowerCase().includes(lower)), [recent, searching, lower]);

  const day = params.day ? { day: params.day } : {};
  const open = (f: LoggableFood) => {
    setPickedFood(f);
    router.push({ pathname: '/food/detail', params: day });
  };
  const loaded = mine !== null && recent !== null;

  return (
    <SafeAreaView style={styles.fill} edges={['left', 'right', 'bottom']}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.head}>
            <Text style={[foodText.title, styles.title, styles.flex]} accessibilityRole="header">
              Add food
            </Text>
            <CloseButton testID="search-food-close" onPress={() => router.back()} />
          </View>
          <View style={styles.search}>
            <SearchIcon />
            <FoodInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search foods by name"
              accessibilityLabel="Search foods by name"
              testID="food-search"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              wrapStyle={styles.flex}
              style={[font(700, 17), styles.searchInput]}
            />
          </View>
          <Pressable
            onPress={() => router.push({ pathname: '/food/custom', params: day })}
            accessibilityRole="button"
            accessibilityLabel="Create a food"
            testID="food-create"
            style={({ pressed }) => [styles.create, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={font(700, 15)}>+ Create a food</Text>
          </Pressable>
          {listError ? (
            <ErrorText testID="food-list-error" code="food_list_failed">
              {listError}
            </ErrorText>
          ) : null}

          {matchRecent.length > 0 ? <Section title={searching ? 'Recent matches' : 'Recent'}>{matchRecent.map((f) => <Row key={f.versionId} testID={`food-recent-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} />)}</Section> : null}
          {matchMine.length > 0 ? <Section title="My foods">{matchMine.map((f) => <Row key={f.versionId} testID={`food-mine-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} />)}</Section> : null}

          {searching ? (
            <Section title="USDA foods">
              {searchError ? (
                <View style={styles.state}>
                  <ErrorText testID="food-search-error" code="food_search_failed">
                    {searchError}
                  </ErrorText>
                  <Pressable onPress={() => setTick((n) => n + 1)} accessibilityRole="button" accessibilityLabel="Try again" testID="food-search-retry" style={({ pressed }) => [styles.create, pressed && { opacity: pressedOpacity }]}>
                    <Text style={font(700, 15)}>Try again</Text>
                  </Pressable>
                </View>
              ) : hits === null ? (
                <View style={styles.state} testID="food-search-loading">
                  <ActivityIndicator color={palette.text2} />
                  {slow ? (
                    <Text style={[font(500, 15), foodText.muted]} testID="food-search-slow" accessibilityLiveRegion="polite">
                      Still searching…
                    </Text>
                  ) : null}
                </View>
              ) : hits.length === 0 ? (
                <Text style={[font(500, 15), foodText.muted, styles.state]} testID="food-search-empty">
                  No foods match. Try another word, or create the food.
                </Text>
              ) : (
                hits.map((h) => (
                  <Row
                    key={h.fdcId}
                    testID={`food-hit-${h.fdcId}`}
                    name={h.name}
                    meta={h.brand}
                    line={macroLine(h.kcal, h.protein, h.carbs, h.fat)}
                    onPress={() => router.push({ pathname: '/food/detail', params: { fdcId: h.fdcId, ...day } })}
                  />
                ))
              )}
            </Section>
          ) : loaded && matchRecent.length === 0 && matchMine.length === 0 && !listError ? (
            <Text style={[font(500, 15), foodText.muted, styles.state]} testID="food-empty">
              Search for a food above, or create your own. Foods you log show up here.
            </Text>
          ) : !loaded ? (
            <View style={styles.state} testID="food-lists-loading">
              <ActivityIndicator color={palette.text2} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={foodText.overline} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.divider} />
      {children}
    </View>
  );
}

function Row({ name, meta, line, onPress, testID }: { name: string; meta: string | null; line: string; onPress: () => void; testID: string }) {
  return (
    <Fragment>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={[name, meta, line].filter(Boolean).join(', ')}
        testID={testID}
        style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.flex}>
          <Text style={font(700, 16)} numberOfLines={2}>
            {name}
          </Text>
          {meta ? <Text style={[font(500, 13), foodText.muted]}>{meta}</Text> : null}
          <Text style={[font(500, 13), foodText.muted]}>{line}</Text>
        </View>
      </Pressable>
      <View style={styles.divider} />
    </Fragment>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingTop: 16, paddingBottom: 96 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  title: { fontSize: 26 },
  // The search box carries the brand colour (owner round 2: it was barely noticeable).
  search: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderRadius: 16, borderWidth: 2, borderColor: palette.primary, backgroundColor: inputFill },
  searchInput: { minHeight: 48 },
  create: { minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 6, marginTop: 8 },
  divider: { height: 1, backgroundColor: palette.divider },
  row: { minHeight: 56, paddingVertical: 10, flexDirection: 'row', alignItems: 'center' },
  state: { paddingVertical: 24, alignItems: 'center', gap: 12 },
});

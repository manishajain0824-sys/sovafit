import { useLocalSearchParams, useRouter } from 'expo-router';
import { numberFit, TITLE_MAX_SCALE } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setEditMeal, setFoodTarget } from '@/lib/food-target';
import { saveOnce } from '@/lib/save-once';
import { Alert, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { numericInputProps } from '@/lib/numeric-keyboard';
import {
  IsoDateSchema,
  MACRO_KEYS,
  MACRO_NAMES,
  MEAL_NAME_MAX,
  MEAL_NOTE_MAX,
  localToday,
  mealTypeOf,
  macroSumHint,
  mealProblems,
  parseMacroInput,
  type MacroKey,
  type MealMacros,
  type LabelFields,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { MoreIcon } from '@/components/food/icons';
import { MealItems } from '@/components/food/meal-items';
import { WhenLine } from '@/components/food/when-picker';
import { Button, ErrorText, Screen } from '@/components/ui';
import { MenuSheet } from '@/components/ui/menu-sheet';
import { CloseButton } from '@/components/ui/nav-buttons';
import { useDiscardGuard } from '@/lib/use-discard-guard';
import { PhotoError } from '@/lib/compress-photo';
import { defaultMinutes, deleteWhenEmptied, minutesOf, missingMealView, savedMacros, savedTime, shownMealType, whenFromParams, whenType, type MealDraft, type PhotoChoice, type When } from '@/lib/food-logic';
import { labelFitQuestion } from '@/lib/label-fit';
import { mealPhotoUrls } from '@/lib/food-api';
import { photoUri } from '@/lib/outbox-files';
import { photoFromParams, pickMealPhoto, type PickedMealPhoto } from '@/lib/pick-meal-photo';
import { copiedLabel, draftFromParams } from '@/lib/meal-prefill';
import { tapHaptic } from '@/lib/log-notifications';
import { useFood } from '@/lib/use-food';
import { inputFill, palette, pressedOpacity, radius, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';

const UNIT: Record<MacroKey, string> = { calories: 'kcal', protein: 'g', carbs: 'g', fat: 'g' };
const toMacroText = (m: MealMacros | null | undefined): Record<MacroKey, string> => ({
  calories: toText(m?.calories ?? null),
  protein: toText(m?.protein ?? null),
  carbs: toText(m?.carbs ?? null),
  fat: toText(m?.fat ?? null),
});
const toText = (n: number | null) => (n === null ? '' : String(n));

/**
 * New meal / Edit meal: a name, a photo, when it was eaten ("Lunch · Today ▾": a meal and a day, the time comes
 * from them), the four numbers (any of them) and a note. Opened from Add a meal (`?day=&minutes=`, maybe a row's
 * numbers or a photo) or from a coach meal (`?coachMealId=`) it starts filled in. × asks before throwing away
 * typing; when editing, ⋯ holds Delete meal. Saving queues the meal on the phone and closes at once.
 */
export default function MealScreen() {
  const large = useLargeText();
  const { text, bigLabel, scheme } = useTheme();
  const router = useRouter();
  const food = useFood();
  const params = useLocalSearchParams<Record<string, string>>();
  const [today] = useState(() => localToday());
  const before = params.id ? (food?.findMeal(params.id) ?? null) : null;
  // New meals only: editing an old one is a different job.
  const completeMeal = useAnalyticsTask('log_meal', !params.id);

  const [initialWhen] = useState<When>(() => {
    if (before) return { day: before.eatenOn, minutes: minutesOf(before.eatenAt), mealType: mealTypeOf(before) };
    const fromParams = whenFromParams(params, today);
    if (fromParams) return fromParams;
    const day = IsoDateSchema.safeParse(params.day).success && params.day <= today ? params.day : today;
    return { day, minutes: defaultMinutes(day, today) };
  });
  const [when, setWhen] = useState<When>(initialWhen);
  // Whether the time was picked: an untouched new meal on today is saved at the moment of saving (see savedTime).
  const [timeTouched, setTimeTouched] = useState(params.whenTouched === '1');
  const [name, setName] = useState(before?.name ?? '');
  const [note, setNote] = useState(before?.note ?? '');
  const [macroText, setMacroText] = useState<Record<MacroKey, string>>(() => toMacroText(before?.macros));
  // The coach meal this was logged from (kept even when the copied numbers are changed before saving).
  const [coachMealId, setCoachMealId] = useState<string | null>(before?.coachMealId ?? null);
  // The label numbers of the meal this was filled in from. They fit those calories and macros, so changing one of these drops them.
  const [copied, setCopied] = useState<Pick<MealDraft, 'macros' | 'label'> | null>(null);
  // What the form started with, so × only asks when something was changed.
  const [start, setStart] = useState(() => JSON.stringify({ name: before?.name ?? '', note: before?.note ?? '', macros: toMacroText(before?.macros) }));
  // Prefill once, when the coach meal list is there (it loads from the phone's copy a moment after opening).
  const [prefilled, setPrefilled] = useState(false);
  const coachMeals = food?.coachMeals;
  useEffect(() => {
    if (before || prefilled || !coachMeals) return;
    const d = draftFromParams(params, coachMeals, today, new Date());
    if (d.name === undefined) return;
    setPrefilled(true);
    setName(d.name);
    setMacroText(toMacroText(d.macros));
    setCoachMealId(d.coachMealId ?? null);
    setCopied(d.macros && d.label ? { macros: d.macros, label: d.label } : null);
    setStart(JSON.stringify({ name: d.name, note: '', macros: toMacroText(d.macros) }));
  }, [before, prefilled, coachMeals, params, today]);
  const [picked, setPicked] = useState<PickedMealPhoto | null>(() => photoFromParams(params));
  const [removedPhoto, setRemovedPhoto] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [storedUrls, setStoredUrls] = useState<Record<string, string>>({});

  const stored = !removedPhoto && !picked ? (before?.photo ?? null) : null;
  const storedThumb = stored && !before?.localPhoto ? stored.thumbPath : null;
  useEffect(() => {
    if (!storedThumb) return;
    let alive = true;
    void mealPhotoUrls([storedThumb]).then((u) => alive && setStoredUrls(u));
    return () => {
      alive = false;
    };
  }, [storedThumb]);

  const parsed = useMemo(() => {
    const macros = { calories: null, protein: null, carbs: null, fat: null } as MealMacros;
    const errors: string[] = [];
    for (const k of MACRO_KEYS) {
      const r = parseMacroInput(k, macroText[k]);
      if ('error' in r) errors.push(r.error);
      else macros[k] = r.value;
    }
    return { macros, errors };
  }, [macroText]);
  const hint = macroSumHint(parsed.macros);
  const photoChanged = removedPhoto || (picked !== null && !photoFromParams(params));
  const dirty =
    JSON.stringify({ name, note, macros: macroText }) !== start ||
    photoChanged ||
    (timeTouched && (when.day !== initialWhen.day || when.minutes !== initialWhen.minutes || whenType(when) !== whenType(initialWhen)));
  // ×, swipe-down and Back ask "Discard changes?" while something was changed.
  const guard = useDiscardGuard(dirty);
  const [menuOpen, setMenuOpen] = useState(false);
  // "+ Add food": the add screens put what is picked into this very meal; the pick shows when this screen comes back.
  useEffect(() => () => setEditMeal(null), []);
  const [reloadKey, setReloadKey] = useState(0);
  const focusedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedBefore.current) setReloadKey((n) => n + 1);
      focusedBefore.current = true;
    }, []),
  );
  function addFood() {
    if (!before) return;
    const target = { meal: mealTypeOf(before), day: before.eatenOn };
    setEditMeal({ ...target, mealId: before.id });
    setFoodTarget(target);
    router.push({ pathname: '/food/add', params: { day: target.day, meal: target.meal } });
  }
  // Foods added by search: the database sums them into the meal's numbers, so the four boxes give way to the list.
  // null = not known yet (an existing meal's foods are still loading, or could not be read): Save waits, so a meal built from
  // foods never looks like a plain one and silently reverts (audit R4).
  const [itemCount, setItemCount] = useState<number | null>(before && before.hasItems !== false ? null : 0);
  const itemsUnknown = itemCount === null;
  const hasItems = (itemCount ?? 0) > 0;
  // The last food removed: the boxes start again from the meal's zeros, not the numbers it had before the foods.
  const hadItems = useRef(false);
  useEffect(() => {
    // null = not read yet (or the read failed): never treat it as "the last food was removed".
    if (itemCount === null) return;
    if (itemCount > 0) hadItems.current = true;
    else if (hadItems.current) {
      hadItems.current = false;
      // Nothing left in it (no name, note or photo on screen): delete it through the queue, as Delete meal does, and
      // leave (Manager, 19 Dec). A meal with any of them stays, with its boxes at 0.
      if (food && before && deleteWhenEmptied({ name, note, hasPhoto: picked !== null || (!removedPhoto && Boolean(before?.photo)) })) {
        void food.remove(before).then(
          () => guard.leave(() => router.back()),
          () => setQueueError("Couldn't delete this meal on your phone. Try again."),
        );
        return;
      }
      const zeros = toMacroText({ calories: 0, protein: 0, carbs: 0, fat: 0 });
      setMacroText(zeros);
      setStart((s) => JSON.stringify({ ...(JSON.parse(s) as object), macros: zeros }));
    }
  }, [itemCount]);

  // One save per screen: a second tap before the first returns is ignored (state would still read false until the next render).
  const saving = useRef(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const SAVE_FAILED = "Couldn't keep this meal on your phone. Free up some space and try again.";

  // Every hook above this line: the returns below must not change how many run (deleting the meal rerenders with
  // `before` gone, and React throws "Rendered fewer hooks than expected").
  if (!food) return null;
  if (params.id && !before) {
    // Audit 9: "gone" only once its day was read; a day not read yet (or that couldn't be) offers a retry instead, so a
    // food just added is never added a second time.
    const missing = missingMealView(params.day ? food.statusOf(params.day) : undefined);
    const day = params.day;
    return (
      <Screen>
        <Text style={text('body')} testID="meal-missing">
          {missing === 'gone' ? 'This meal isn’t here any more.' : missing === 'loading' ? 'Loading…' : 'Couldn’t load this meal. Check your connection and try again.'}
        </Text>
        {missing === 'offline' && day ? <Button title="Try again" testID="meal-missing-retry" onPress={() => void food.loadDay(day)} /> : null}
        <Button title="Back to Food" onPress={() => router.back()} />
      </Screen>
    );
  }

  const thumb = picked
    ? photoUri(picked.local.thumbUri)
    : stored
      ? before?.localPhoto
        ? photoUri(before.localPhoto.thumbUri)
        : storedUrls[stored.thumbPath]
      : undefined;
  const hasPhoto = picked !== null || stored !== null;

  function askPhoto() {
    const options: Parameters<typeof Alert.alert>[2] = [
      { text: 'Take photo', onPress: () => void addPhoto('camera') },
      { text: 'Choose photo', onPress: () => void addPhoto('library') },
    ];
    if (hasPhoto) {
      options.push({
        text: 'Remove photo',
        style: 'destructive',
        onPress: () => {
          setPicked(null);
          setRemovedPhoto(true);
        },
      });
    }
    options.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(hasPhoto ? 'Meal photo' : 'Add a photo', undefined, options);
  }

  async function addPhoto(source: 'camera' | 'library') {
    setProblems([]);
    setBusy(true);
    try {
      const p = await pickMealPhoto(source);
      if (p) setPicked(p);
    } catch (e) {
      setProblems([e instanceof PhotoError ? e.message : "Couldn't prepare that photo. Please try another."]);
    } finally {
      setBusy(false);
    }
  }

  // Back to where Add a meal or a coach meal was opened from; an edit goes back one step.
  const leave = () => (params.coachMealId ? router.dismissTo('/food') : params.minutes && !before ? router.dismissAll() : router.back());


  /** `label`: the label numbers to save with, once the client chose to leave out the ones that don't fit. */
  function save(label?: LabelFields) {
    if (!food || itemsUnknown) return;
    const all = [...parsed.errors, ...mealProblems({ macros: parsed.macros, hasPhoto: hasPhoto || hasItems, name, note })];
    setProblems(all);
    if (all.length > 0) return;
    // A meal of foods has its label numbers from them; only typed ones can stop fitting. Nothing is saved until the answer.
    const misfit = label || hasItems ? null : labelFitQuestion(before?.label, parsed.macros);
    if (misfit) {
      Alert.alert(misfit.title, misfit.text, [
        { text: 'Go back', style: 'cancel' },
        { text: misfit.save, onPress: () => save(misfit.keep) },
      ]);
      return;
    }
    const choice: PhotoChoice = picked ? { kind: 'new', local: picked.local, width: picked.width, height: picked.height } : stored ? { kind: 'keep' } : { kind: 'none' };
    setQueueError(null);
    setBusy(true);
    void saveOnce(
      saving,
      () => food.save(before, { ...savedTime({ isNew: !before, touched: timeTouched, day: when.day, minutes: when.minutes, openedOn: today }), ...shownMealType(before !== null, timeTouched, when), name, note, macros: savedMacros(hasItems, parsed.macros, before), coachMealId, ...copiedLabel(copied, parsed.macros), ...(label ? { label } : {}) }, choice),
      // The phone could not queue the meal: stay here with it still on screen, rather than closing and losing it.
      () => {
        setBusy(false);
        setQueueError(SAVE_FAILED);
      },
    ).then((done) => {
      if (!done) return;
      if (!before) tapHaptic();
      completeMeal({ variant: hasPhoto ? 'photo' : 'macros' });
      guard.leave(leave);
    });
  }

  function confirmDelete() {
    if (!food || !before) return;
    Alert.alert('Delete this meal?', 'It will be removed from your food log and your coach’s view.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          // The same once-at-a-time guard as Save, so a double tap cannot delete (or save) twice.
          if (saving.current) return;
          setBusy(true);
          void saveOnce(saving, () => food.remove(before), () => {
            setBusy(false);
            setQueueError("Couldn't delete this meal on your phone. Try again.");
          }).then((ok) => {
            if (ok) guard.leave(() => router.back());
          });
        },
      },
    ]);
  }


  return (
    <Screen
      inSheet
      footer={
        <View style={styles.footer}>
          <Pressable
            onPress={() => save()}
            disabled={busy || itemsUnknown}
            accessibilityRole="button"
            accessibilityLabel="Save meal"
            accessibilityState={{ disabled: busy || itemsUnknown, busy }}
            testID="meal-save"
            ph-label="log_meal_save"
            style={({ pressed }) => [styles.save, (pressed || busy) && { opacity: pressedOpacity }]}
          >
            <Text style={[font(800, 17), styles.onPrimary, bigLabel()]}>{busy ? 'Saving…' : 'Save meal'}</Text>
          </Pressable>
        </View>
      }
      // Pinned: the title and close stay in view while the keyboard is up; only the fields scroll (build 13 review).
      header={
        <View style={styles.header}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header">
            {before ? 'Edit meal' : 'New meal'}
          </Text>
          {before ? (
            <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More" testID="meal-more" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
              <MoreIcon />
            </Pressable>
          ) : null}
          <CloseButton testID="meal-cancel" onPress={() => router.back()} />
        </View>
      }
    >
      <MenuSheet
        title={menuOpen ? '' : null}
        items={[{ label: 'Delete meal', icon: 'bin', testID: 'meal-delete', destructive: true, onPress: confirmDelete }]}
        onClose={() => setMenuOpen(false)}
      />

      <View style={[painterCardStyle('l1', scheme), styles.detailsCard]}>
      <View style={styles.field}>
        <Text style={font(700, 15)}>Name</Text>
        <FoodInput
          testID="meal-name"
          accessibilityLabel="Name"
          value={name}
          onChangeText={setName}
          maxLength={MEAL_NAME_MAX}
          placeholder="e.g. Chicken and rice"
          style={[font(500, 17), styles.input]}
        />
      </View>

      <View style={styles.photoRow}>
        <Pressable
          onPress={askPhoto}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={hasPhoto ? 'Change or remove the photo' : 'Add a photo (optional)'}
          testID={hasPhoto ? 'meal-change-photo' : 'meal-add-photo'}
          style={({ pressed }) => [styles.photoSlot, hasPhoto && styles.photoSlotFull, pressed && { opacity: pressedOpacity }]}
        >
          {hasPhoto ? (
            thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors testID="meal-editor-photo" /> : null
          ) : (
            <Text style={[font(700, 13), foodText.muted, styles.center]} {...numberFit(large)} {...(large ? { maxFontSizeMultiplier: TITLE_MAX_SCALE } : {})}>+ Photo</Text>
          )}
        </Pressable>
        <View style={styles.flex}>
          <WhenLine
            when={when}
            today={today}
            testID="meal-time"
            onChange={(w) => {
              setTimeTouched(true);
              setWhen(w);
            }}
          />
        </View>
      </View>
      </View>

      {before ? <MealItems mealId={before.id} onItems={setItemCount} onChanged={() => void food.loadDay(before.eatenOn)} onAdd={addFood} reloadKey={reloadKey} /> : null}
      {queueError ? (
        <ErrorText testID="meal-queue-error" code="meal_item_failed">
          {queueError}
        </ErrorText>
      ) : null}
      {itemsUnknown ? (
        <Text style={[font(500, 13), foodText.muted]} testID="meal-items-checking" accessibilityLiveRegion="polite">
          Checking this meal’s foods… Save is on hold until they load (needs signal).
        </Text>
      ) : null}
      {hasItems ? (
        <Text style={[font(500, 13), foodText.muted]} testID="meal-items-total">
          {`Total ${before?.macros.calories ?? 0} kcal, from the foods above`}
        </Text>
      ) : (
        <>
      <View style={styles.grid}>
        {MACRO_KEYS.map((k) => (
          <View key={k} style={[styles.field, styles.cell, painterCardStyle('tile', scheme), { gap: 6 }]}>
            <Text style={font(700, 15)}>{MACRO_NAMES[k]}</Text>
            <View style={[styles.input, styles.unitBox]}>
              <FoodInput
                testID={`meal-${k}`}
                accessibilityLabel={`${MACRO_NAMES[k]} in ${UNIT[k] === 'g' ? 'grams' : 'kcal'}`}
                value={macroText[k]}
                onChangeText={(v) => {
                  setMacroText((t) => ({ ...t, [k]: v }));
                  if (problems.length > 0) setProblems([]);
                }}
                {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
                placeholder="—"
                wrapStyle={styles.flex}
                style={[font(800, 18), styles.number]}
              />
              <Text style={[font(700, 14), foodText.muted]}>{UNIT[k]}</Text>
            </View>
          </View>
        ))}
      </View>
      {/* Under the numbers it is (almost always) about: "Add a photo or at least one of …". */}
      {problems.map((p) => (
        <ErrorText key={p} testID="meal-problem" code="meal_details_invalid">
          {p}
        </ErrorText>
      ))}
      {hint ? (
        <Text style={font(500, 14)} testID="meal-kcal-hint">
          {hint}
        </Text>
      ) : null}
      <Text style={[font(500, 13), foodText.muted]}>Fill in what you know</Text>
        </>
      )}

      <View style={styles.field}>
        <Text style={font(700, 15)}>{`Note for ${food?.coachName ?? 'your coach'} (optional)`}</Text>
        <FoodInput
          testID="meal-note"
          accessibilityLabel="Note"
          value={note}
          onChangeText={setNote}
          maxLength={MEAL_NOTE_MAX}
          multiline
          style={[font(500, 16), styles.input, styles.note]}
        />
      </View>

    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 6 },
  // Flat fields: one grey box with a visible edge, no box around it.
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photoSlot: {
    width: 72,
    height: 72,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoSlotFull: { borderStyle: 'solid', backgroundColor: palette.surface },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: { flexBasis: '47%', flexGrow: 1 },
  detailsCard: { gap: 12 },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 46 },
  note: { minHeight: 80, paddingVertical: 12, textAlignVertical: 'top' },
  footer: { paddingTop: 8 },
  save: { minHeight: 52, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },

  onInk: { color: white },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  IsoDateSchema,
  LABEL_KEYS,
  MACRO_KEYS,
  MACRO_NAMES,
  MEAL_NAME_MAX,
  MEAL_NOTE_MAX,
  foodErrorMessage,
  labelProblems,
  localToday,
  mealFoodPayload,
  mealProblems,
  parseLabelInput,
  parseMacroInput,
  saveFoodCheck,
  type LabelFields,
  type LabelKey,
  type MacroKey,
  type MealMacros,
  type PerUnit,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { ManualLabelFields } from '@/components/food/manual-label-fields';
import { SaveFoodSheet } from '@/components/food/save-food-sheet';
import { WhenLine } from '@/components/food/when-picker';
import { ErrorText, Screen } from '@/components/ui';
import { KitAccentEdge } from '@/components/ui/accent-edge';
import { BackButton } from '@/components/ui/nav-buttons';
import { accentWashImage, painterCardStyle } from '@/components/ui/painter-style';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import { afterKeyboard } from '@/lib/after-keyboard';
import { PhotoError } from '@/lib/compress-photo';
import { numberBoxEdge } from '@/lib/create-form';
import { defaultMinutes, savedTime, shownMealType, whenFromParams, type PhotoChoice, type When } from '@/lib/food-logic';
import { FoodCallError, saveCustomFood } from '@/lib/food-items-api';
import { setCreatedNote } from '@/lib/food-pick';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { tapHaptic } from '@/lib/log-notifications';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { photoUri } from '@/lib/outbox-files';
import { pickMealPhoto, type PickedMealPhoto } from '@/lib/pick-meal-photo';
import { saveOnce } from '@/lib/save-once';
import { useSession } from '@/lib/session';
import { useDiscardGuard } from '@/lib/use-discard-guard';
import { useFood } from '@/lib/use-food';
import { useLargeText } from '@/lib/use-large-text';
import { inputFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const UNIT: Record<MacroKey, string> = { calories: 'kcal', protein: 'g', carbs: 'g', fat: 'g' };
const NO_NUMBERS: Record<MacroKey, string> = { calories: '', protein: '', carbs: '', fat: '' };
const NO_LABEL: Record<LabelKey, string> = { sugar: '', addedSugar: '', fiber: '', satFat: '', sodium: '' };
const SAVE_FAILED = "Couldn't keep this meal on your phone. Free up some space and try again.";

const Chevron = ({ up, color }: { up: boolean; color: string }) => (
  <Svg width={18} height={18} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Path d={up ? 'M6 14.5l6-6 6 6' : 'M6 9.5l6 6 6-6'} fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/**
 * The one Create form, "New meal" (picture v9, approved 1 Jan 2027): Create on Add food, Assigned's pill, the Food tab's
 * Type icon and search's "+ Create a food" open it straight away. Name, + Photo and "Lunch · Today"; the four numbers
 * ("Fill in what you know") with sugar, fiber and sodium folded away; a note for the coach, folded away. Two pills stay
 * at the very end, above the keyboard too: "Log once" logs the meal as New meal always did (a photo or one number is
 * enough); "Log and save" first needs a name and all four numbers, then asks about how much it was and keeps the food
 * in My foods per 100 g (mealFoodPayload) as well as logging the meal.
 */
export default function CreateScreen() {
  const large = useLargeText();
  const { scheme, colors, bigLabel } = useTheme();
  const router = useRouter();
  const food = useFood();
  const { workspace } = useSession();
  const params = useLocalSearchParams<Record<string, string>>();
  const [today] = useState(() => localToday());
  const completeMeal = useAnalyticsTask('log_meal', true);

  const [initialWhen] = useState<When>(() => {
    const fromParams = whenFromParams(params, today);
    if (fromParams) return fromParams;
    const day = IsoDateSchema.safeParse(params.day).success && params.day <= today ? params.day : today;
    return { day, minutes: defaultMinutes(day, today) };
  });
  const [when, setWhen] = useState<When>(initialWhen);
  // An untouched time on today is saved at the moment of saving (see savedTime), as on New meal.
  const [timeTouched, setTimeTouched] = useState(params.whenTouched === '1');
  const [name, setName] = useState('');
  const [numbers, setNumbers] = useState<Record<MacroKey, string>>(NO_NUMBERS);
  const [labelText, setLabelText] = useState<Record<LabelKey, string>>(NO_LABEL);
  const [labelOpen, setLabelOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [picked, setPicked] = useState<PickedMealPhoto | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  // "Log and save" with something missing: the name box's message, the empty number boxes and the line above the pills.
  const [nameError, setNameError] = useState<string | null>(null);
  const [missing, setMissing] = useState<MacroKey[]>([]);
  const [saveLine, setSaveLine] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<PerUnit>('g');
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const parsed = useMemo(() => {
    const macros = { calories: null, protein: null, carbs: null, fat: null } as MealMacros;
    const errors: string[] = [];
    for (const k of MACRO_KEYS) {
      const r = parseMacroInput(k, numbers[k]);
      if ('error' in r) errors.push(r.error);
      else macros[k] = r.value;
    }
    const label: LabelFields = {};
    const labelErrors: string[] = [];
    for (const k of LABEL_KEYS) {
      const r = parseLabelInput(k, labelText[k]);
      if ('error' in r) labelErrors.push(r.error);
      else if (r.value !== null) label[k] = r.value;
    }
    labelErrors.push(...labelProblems(label, macros));
    return { macros, errors, label, labelErrors };
  }, [numbers, labelText]);

  const dirty = name !== '' || note !== '' || picked !== null || MACRO_KEYS.some((k) => numbers[k] !== '') || LABEL_KEYS.some((k) => labelText[k] !== '');
  const guard = useDiscardGuard(dirty, busy);

  if (!food) return null;
  const hasPhoto = picked !== null;

  /** Problems that stop either pill (a bad number, a label number above its whole, no photo and no number). */
  function formProblems(): string[] {
    if (parsed.labelErrors.length > 0) setLabelOpen(true); // and it stays open while the number is retyped
    return [...parsed.errors, ...parsed.labelErrors, ...mealProblems({ macros: parsed.macros, hasPhoto, name, note })];
  }

  function clearSaveMarks() {
    setNameError(null);
    setMissing([]);
    setSaveLine(null);
  }

  function logMeal(after?: () => void) {
    if (!food) return;
    const choice: PhotoChoice = picked ? { kind: 'new', local: picked.local, width: picked.width, height: picked.height } : { kind: 'none' };
    setQueueError(null);
    setBusy(true);
    void saveOnce(
      saving,
      () =>
        food.save(
          null,
          { ...savedTime({ isNew: true, touched: timeTouched, day: when.day, minutes: when.minutes, openedOn: today }), ...shownMealType(false, timeTouched, when), name: name.trim(), note, macros: parsed.macros, coachMealId: null, label: parsed.label },
          choice,
        ),
      // The phone could not queue the meal: stay here with it still on screen.
      () => {
        setBusy(false);
        setQueueError(SAVE_FAILED);
      },
    ).then((done) => {
      if (!done) return;
      tapHaptic();
      after?.();
      completeMeal({ variant: hasPhoto ? 'photo' : 'macros' });
      guard.leave(() => router.dismissAll());
    });
  }

  function logOnce() {
    if (busy) return;
    clearSaveMarks();
    const all = formProblems();
    setProblems(all);
    if (all.length === 0) logMeal();
  }

  function logAndSave() {
    if (busy) return;
    if (parsed.labelErrors.length > 0) setLabelOpen(true);
    // A typed number that is not a number comes first; then the name and the four numbers a saved food needs
    // (an empty form shows the name message, the yellow line and four marked boxes, not "a photo or a number").
    const typed = [...parsed.errors, ...parsed.labelErrors];
    setProblems(typed);
    if (typed.length > 0) return;
    const check = saveFoodCheck({ name, numbers });
    if (!check.ok) {
      setNameError(check.name);
      setMissing(check.missing);
      setSaveLine(check.line);
      // VoiceOver has no live regions: say the line out loud (the name box's message says itself).
      if (check.line) AccessibilityInfo.announceForAccessibility(check.line);
      return;
    }
    clearSaveMarks();
    const rest = mealProblems({ macros: parsed.macros, hasPhoto, name, note });
    setProblems(rest);
    if (rest.length > 0) return;
    setSheetError(null);
    // The keyboard goes first: a sheet opened over it showed only its scrim on a standard iPhone.
    afterKeyboard(() => setSheetOpen(true));
  }

  async function saveFood() {
    if (!workspace || saving.current) return;
    const { calories, protein, carbs, fat } = parsed.macros;
    if (calories === null || protein === null || carbs === null || fat === null) return;
    const r = mealFoodPayload({ name, macros: { calories, protein, carbs, fat }, label: parsed.label, amount, unit }, workspace.workspaceId);
    if ('error' in r) {
      setSheetError(r.error);
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      // The food first (it needs a signal): a failure leaves everything on screen, and nothing is logged twice.
      await saveCustomFood(r.food);
    } catch (e) {
      setSheetError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
      setBusy(false);
      return;
    } finally {
      saving.current = false;
    }
    setSheetOpen(false);
    // Add food says once where it went: "✓ [name] is saved in Saved > Foods > Created".
    logMeal(() => setCreatedNote(name.trim()));
  }

  function askPhoto() {
    const options: Parameters<typeof Alert.alert>[2] = [
      { text: 'Take photo', onPress: () => void addPhoto('camera') },
      { text: 'Choose photo', onPress: () => void addPhoto('library') },
    ];
    if (hasPhoto) options.push({ text: 'Remove photo', style: 'destructive', onPress: () => setPicked(null) });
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

  const changeNumber = (k: MacroKey, v: string) => {
    setNumbers((t) => ({ ...t, [k]: v }));
    if (problems.length > 0) setProblems([]);
    // The line goes once every box it asked for has something in it.
    if (saveLine && missing.every((m) => (m === k ? v : numbers[m]).trim() !== '')) setSaveLine(null);
  };

  const actions = (
      <View style={styles.footer}>
        {saveLine ? (
          <View style={styles.warn} testID="create-save-line" accessible accessibilityLiveRegion="polite">
            <Svg width={19} height={19} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path d="M12 4 21 19.5H3z" fill="none" stroke={colors.text} strokeWidth={2.2} strokeLinejoin="round" />
              <Path d="M12 10v4.5M12 17.2v.2" fill="none" stroke={colors.text} strokeWidth={2.2} strokeLinecap="round" />
            </Svg>
            <Text style={[font(700, 13.5), styles.flex]}>{saveLine}</Text>
          </View>
        ) : null}
        <View style={[styles.pills, large && styles.pillsStacked]}>
          <Pressable
            onPress={logOnce}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Log once, just this meal"
            accessibilityState={{ disabled: busy, busy }}
            testID="create-log-once"
            ph-label="log_create_once"
            style={({ pressed }) => [styles.pill, !large && styles.flex, styles.primary, (pressed || busy) && { opacity: pressedOpacity }]}
          >
            <Text style={[font(800, 16.5), styles.onPrimary, styles.center, bigLabel()]}>{busy && !sheetOpen ? 'Saving…' : 'Log once'}</Text>
            <Text style={[font(700, 12.5), styles.onPrimary, styles.sub]}>just this meal</Text>
          </Pressable>
          <Pressable
            onPress={logAndSave}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Log and save, keep it in my foods"
            accessibilityState={{ disabled: busy }}
            testID="create-log-save"
            ph-label="log_create_save"
            style={({ pressed }) => [styles.pill, !large && styles.flex, styles.outline, (pressed || busy) && { opacity: pressedOpacity }]}
          >
            <Text style={[font(800, 16.5), styles.center, bigLabel()]}>Log and save</Text>
            <Text style={[font(700, 12.5), styles.sub]}>keep it in my foods</Text>
          </Pressable>
        </View>
      </View>
  );

  return (
    <Screen
      inSheet
      // Pinned above the keyboard: the line and both pills stay in view while typing, on the smallest iPhones too.
      // At large text they scroll with the form instead, or they would leave only a strip of it.
      footer={large ? undefined : actions}
      footerLine={false}
      header={
        <View style={styles.header}>
          <BackButton testID="create-back" onPress={() => router.back()} />
          <Text style={[foodText.title, styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            New meal
          </Text>
          <View style={styles.side} />
        </View>
      }
    >
      <View style={[painterCardStyle('l1', scheme), styles.card]}>
        <View style={styles.field}>
          <Text style={font(700, 14.5)}>Name</Text>
          <FoodInput
            testID="create-name"
            accessibilityLabel="Name"
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (nameError) setNameError(null);
              if (problems.length > 0) setProblems([]);
            }}
            maxLength={MEAL_NAME_MAX}
            placeholder="e.g. Chicken and rice"
            placeholderTextColor={palette.text3}
            style={[font(500, 16), styles.input, nameError ? styles.inputError : null]}
          />
          {nameError ? (
            <ErrorText testID="create-name-error" code="custom_food_invalid">
              {nameError}
            </ErrorText>
          ) : null}
        </View>
        <View style={[styles.photoRow, large && styles.photoRowStacked]}>
          <Pressable
            onPress={askPhoto}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={hasPhoto ? 'Change or remove the photo' : 'Add a photo (optional)'}
            testID={hasPhoto ? 'create-change-photo' : 'create-add-photo'}
            style={({ pressed }) => [styles.photoSlot, large && styles.photoSlotLarge, hasPhoto && styles.photoSlotFull, pressed && { opacity: pressedOpacity }]}
          >
            {picked ? (
              <Image source={{ uri: photoUri(picked.local.thumbUri) }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors testID="create-photo" />
            ) : (
              <Text style={[font(700, 12.5), foodText.muted, styles.center]} numberOfLines={1} {...(large ? { maxFontSizeMultiplier: TITLE_MAX_SCALE } : {})}>
                + Photo
              </Text>
            )}
          </Pressable>
          {/* At large text the meal and day get the whole width, so "Breakfast" never breaks inside the word. */}
          <View style={large ? styles.whenStacked : styles.flex}>
            <WhenLine
              when={when}
              today={today}
              testID="create-time"
              onChange={(w) => {
                setTimeTouched(true);
                setWhen(w);
              }}
            />
          </View>
        </View>
      </View>

      <View style={[painterCardStyle('l1', scheme), styles.card, styles.accent, { backgroundImage: accentWashImage(scheme) }]} testID="create-nutrition">
        <KitAccentEdge />
        <View style={[styles.nutritionHead, large && styles.wrap]}>
          <Text style={font(800, 16)} accessibilityRole="header">
            Nutrition
          </Text>
          <Text style={[font(500, 12.5), foodText.muted]}>Fill in what you know</Text>
        </View>
        {/* At large text one number a row, as Micronutrients does: "Calories" and "kcal" get the whole width. */}
        <View style={large ? styles.gridColumn : styles.grid}>
          {MACRO_KEYS.map((k) => (
            <View key={k} style={large ? styles.cellLarge : styles.cell}>
              <Text style={[font(500, 13), foodText.muted]}>{MACRO_NAMES[k]}</Text>
              <View style={[styles.input, styles.unitBox, numberBoxEdge(k, missing, numbers[k]) === 'warning' && styles.inputWarn]} testID={`create-${k}-box`}>
                <FoodInput
                  testID={`create-${k}`}
                  accessibilityLabel={`${MACRO_NAMES[k]} in ${UNIT[k] === 'g' ? 'grams' : 'kcal'}`}
                  accessibilityHint={numberBoxEdge(k, missing, numbers[k]) === 'warning' ? 'Needed to save it. 0 is fine.' : undefined}
                  value={numbers[k]}
                  onChangeText={(v) => changeNumber(k, v)}
                  {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
                  placeholder="–"
                  placeholderTextColor={palette.text2}
                  wrapStyle={styles.flex}
                  style={[font(800, 17), styles.number]}
                />
                <Text style={[font(700, 13.5), foodText.muted]}>{UNIT[k]}</Text>
              </View>
            </View>
          ))}
        </View>
        <ManualLabelFields
          text={labelText}
          heading={{ strong: 'Sugar, fiber, sodium', soft: 'optional' }}
          onChange={(k, v) => {
            setLabelOpen(true);
            setLabelText((t) => ({ ...t, [k]: v }));
            if (problems.length > 0) setProblems([]);
          }}
          open={labelOpen}
          onToggle={() => setLabelOpen((o) => !o)}
          natural={parsed.label.sugar !== undefined && parsed.label.addedSugar !== undefined && parsed.label.addedSugar <= parsed.label.sugar ? Math.round((parsed.label.sugar - parsed.label.addedSugar) * 10) / 10 : null}
        />
      </View>
      {/* Under the numbers it is (almost always) about: "Add a photo or at least one of …". */}
      {problems.map((p) => (
        <ErrorText key={p} testID="create-problem" code="meal_details_invalid">
          {p}
        </ErrorText>
      ))}
      {queueError ? (
        <ErrorText testID="create-queue-error" code="meal_item_failed">
          {queueError}
        </ErrorText>
      ) : null}

      <View style={[painterCardStyle('l1', scheme), styles.noteCard]}>
        <Pressable
          onPress={() => setNoteOpen((o) => !o)}
          disabled={note.trim() !== ''}
          accessibilityRole="button"
          accessibilityLabel="Note for your coach, optional"
          accessibilityState={{ expanded: noteOpen || note !== '' }}
          testID="create-note-toggle"
          style={({ pressed }) => [styles.noteHead, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[font(800, 14.5), styles.flex]}>
            Note for your coach
            <Text style={[font(500, 13.5), foodText.muted]}>{'  optional'}</Text>
          </Text>
          <Chevron up={noteOpen || note !== ''} color={colors.accentText} />
        </Pressable>
        {noteOpen || note !== '' ? (
          <FoodInput
            testID="create-note"
            accessibilityLabel="Note for your coach"
            value={note}
            onChangeText={setNote}
            maxLength={MEAL_NOTE_MAX}
            multiline
            autoFocus={note === ''}
            style={[font(500, 16), styles.input, styles.note]}
          />
        ) : null}
      </View>

      {large ? actions : null}

      <SaveFoodSheet
        visible={sheetOpen}
        amount={amount}
        unit={unit}
        error={sheetError}
        busy={busy}
        onAmount={(v) => {
          setAmount(v);
          if (sheetError) setSheetError(null);
        }}
        onUnit={(u) => {
          setUnit(u);
          if (sheetError) setSheetError(null);
        }}
        onSave={() => void saveFood()}
        onClose={() => setSheetOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  title: { flex: 1, textAlign: 'center', fontSize: 23, lineHeight: 30 },
  side: { width: 44 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  wrap: { flexWrap: 'wrap', rowGap: 8 },
  card: { gap: 12 },
  accent: { paddingLeft: 19 },
  field: { gap: 7 },
  input: { minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderColor: palette.controlEdge, backgroundColor: inputFill, paddingHorizontal: 14 },
  inputError: { borderColor: palette.danger },
  inputWarn: { borderColor: palette.warning, borderWidth: 2 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photoRowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 10 },
  whenStacked: { alignSelf: 'stretch' },
  photoSlot: { width: 64, height: 64, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: palette.controlEdge, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  // At large text the box grows around "+ Photo" so the words never touch the dashed edge.
  photoSlotLarge: { width: 'auto', height: 'auto', minWidth: 64, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  photoSlotFull: { borderStyle: 'solid', backgroundColor: palette.surface },
  nutritionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 10 },
  cell: { flexBasis: '46%', flexGrow: 1, gap: 5 },
  gridColumn: { flexDirection: 'column', gap: 10 },
  cellLarge: { alignSelf: 'stretch', gap: 5 },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 44 },
  noteCard: { paddingVertical: 0, gap: 0 },
  noteHead: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: { minHeight: 80, paddingVertical: 12, marginBottom: 14, textAlignVertical: 'top' },
  footer: { paddingTop: 8 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 2, marginBottom: 10, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 14, backgroundColor: palette.warningBg, borderWidth: 1, borderColor: palette.warning },
  pills: { flexDirection: 'row', gap: 10 },
  pillsStacked: { flexDirection: 'column' },
  pill: { minHeight: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  primary: { backgroundColor: palette.primary },
  outline: { backgroundColor: palette.card, borderWidth: 2, borderColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
  sub: { opacity: 0.85, textAlign: 'center' },
});

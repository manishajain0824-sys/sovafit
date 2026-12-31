import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { calorieWarning, canEditCustomFood, customFoodFormFrom, customFoodPayload, emptyCustomFoodForm, foodErrorMessage, foodLoadErrorMessage, isUuid, naturalSugar, switchFoodMode, type CustomFoodField, type CustomFoodForm, type FoodMode, type LoggableFood, type ShareResult } from '@caltracker/shared';
import { AccentCard, ShareCard } from '@/components/food/community-ui';
import { FoodSkeleton } from '@/components/food/food-ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { isMoreField, LabelNumbersCard, NutrientCards, PerAmountCard } from '@/components/food/custom-food-fields';
import { LabelNote } from '@/components/food/label-ui';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { Button, ErrorText, Screen, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { cleanBarcode } from '@/lib/barcode-scan';
import { afterSaveTarget, customFormDirty, errorsAfterChange, errorsFromSave, formNotes, type FieldErrors } from '@/lib/custom-food-form';
import { setCreatedNote, setPickedFood, setSharedSave } from '@/lib/food-pick';
import { takeLabelDraft } from '@/lib/label-draft-store';
import { useLabelPhoto } from '@/lib/label-photo-flag';
import { formFromDraft, labelNote, marksAfterChange, type LabelMarks } from '@/lib/label-flow';
import { FoodCallError, fetchCustomFood, fetchCustomFoodByVersion, saveCustomFood, saveSharedFood } from '@/lib/food-items-api';
import { useSession } from '@/lib/session';
import { useDiscardGuard } from '@/lib/use-discard-guard';
import { inputFill, palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const BASICS: { key: 'name' | 'brand'; label: string; placeholder?: string }[] = [
  { key: 'name', label: 'Name', placeholder: 'e.g. Peanut crunch bar' },
  { key: 'brand', label: 'Brand (optional)' },
];

/**
 * Create a food: name and brand, "Values per [100] [g|ml]" or "1 piece" (what one is called and its weight), calories / protein / carbs / fat in a 2-column grid, then
 * "More from the label". Numbers are typed per that amount and saved per 100 g; the amount becomes "1 serving (40 g)"
 * (customFoodPayload). Needs a signal.
 * `?barcode=` (a scan that found nothing): the food is saved with the barcode, so the next scan in this workspace finds it.
 * Such a food can be shared ("Share with everyone", off by default): then the Saved screen says whether it is shared or waits.
 * `?edit=<food id>`: edit or delete my own food (the server refuses anyone else's).
 * `?label=1` (from "Photograph the label"): the boxes are filled from the photo's reading, which is taken once from
 * memory; a note on top says to check it, unsure boxes carry a "Check" tag, and nothing is saved until Save food.
 */
export default function CustomFoodScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ barcode?: string; edit?: string; day?: string; label?: string; share?: string }>();
  const editId = isUuid(params.edit) ? params.edit : null;
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const [form, setForm] = useState<CustomFoodForm>(emptyCustomFoodForm);
  // What the form held when it opened (an edit: as loaded), so Close asks only after something was typed.
  const [start, setStart] = useState<CustomFoodForm>(emptyCustomFoodForm);
  const [problems, setProblems] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The calorie note shows once a number field has been left or Save was pressed, not while typing (and is read out then).
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(editId !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saving = useRef(false);
  // Set only when the form was filled from a label photo: which boxes say "Check". Typing in a box takes its tag away.
  const [marks, setMarks] = useState<LabelMarks | null>(null);
  const fromLabel = !editId && params.label === '1';
  useEffect(() => {
    if (!fromLabel) return;
    // Taken once: a form reopened later starts empty. `start` stays empty, so Close asks before the reading is lost.
    const draft = takeLabelDraft();
    if (!draft) return;
    const filled = formFromDraft(draft);
    setForm(filled.form);
    setMarks(filled.marks);
  }, [fromLabel]);
  // A new food: the scanned digits, saved with it (not shown on the page). An edit sends none, so the saved one is kept.
  const barcode = editId ? null : cleanBarcode(params.barcode);
  // "Share with everyone" is offered for a food typed in after a scan, and again when a food that waits for a check is
  // put right (?edit=&share=1). Off until the person turns it on; in that second case they already had.
  const again = editId !== null && params.share === '1';
  const canShare = barcode !== null || again;
  const [share, setShare] = useState(again);
  const labelPhoto = useLabelPhoto();
  const guard = useDiscardGuard(!loading && !loadError && customFormDirty(start, form));

  useEffect(() => {
    if (!editId) return;
    let live = true;
    fetchCustomFood(editId).then(
      (f) => {
        if (!live) return;
        if (!f || !canEditCustomFood(f, me)) setLoadError("You can only edit foods you created.");
        else {
          setForm(customFoodFormFrom(f));
          setStart(customFoodFormFrom(f));
        }
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setLoadError(foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [editId, me]);

  async function remove() {
    if (!workspace || !editId || saving.current) return;
    saving.current = true;
    setBusy(true);
    setProblems([]);
    try {
      await saveCustomFood({ workspace_id: workspace.workspaceId, id: editId, delete: true });
      guard.leave(() => router.back());
    } catch (e) {
      setProblems([foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal)]);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const confirmRemove = () =>
    Alert.alert('Delete this food?', 'It leaves My foods and the next scan of its barcode will not find it. Meals you already logged keep it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);

  async function save() {
    if (!workspace || saving.current || loading || loadError) return;
    setChecked(true);
    const r = customFoodPayload(form, workspace.workspaceId, editId, barcode);
    if ('errors' in r) {
      const shown = errorsFromSave(r);
      setProblems(shown.problems);
      setFieldErrors(shown.fields);
      return;
    }
    saving.current = true;
    setBusy(true);
    setProblems([]);
    setFieldErrors({});
    try {
      const saved: ShareResult = canShare && (share || again) ? await saveSharedFood(r.food, share) : { versionId: await saveCustomFood(r.food), status: 'private' };
      const { versionId } = saved;
      if (saved.status !== 'private') {
        const food = await fetchCustomFoodByVersion(versionId).catch(() => null);
        if (food) {
          setSharedSave({ food, waiting: saved.status === 'held' ? saved.reasons : null });
          guard.leave(() => router.replace({ pathname: '/food/saved', params: params.day ? { day: params.day } : {} }));
          return;
        }
      }
      // A new food opens its detail page (this form is replaced, so Back lands on the add-food sheet); an edit goes back.
      let created: LoggableFood | null = null;
      if (!editId) created = await fetchCustomFoodByVersion(versionId).catch(() => null);
      const next = afterSaveTarget(!!editId, !!created, params.day);
      if (next.to === 'detail' && created) {
        setPickedFood(created);
        guard.leave(() => router.replace({ pathname: '/food/detail', params: next.params }));
      } else {
        // Went back instead (an edit, or the new food could not be read): a new food gets the "saved in Saved > Foods > Created" note.
        if (!editId) setCreatedNote(form.name.trim());
        guard.leave(() => router.back());
      }
    } catch (e) {
      setProblems([(e instanceof FoodCallError ? e.hint : null) ?? foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal)]);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  // Typing clears that field's message (a new amount or unit clears all) and the whole-food ones; Save checks again.
  const change = (key: CustomFoodField, v: string) => {
    // Typing under "More from the label" keeps it open, even if clearing the box would otherwise fold it shut.
    if (isMoreField(key)) setMoreOpen(true);
    setForm((p) => ({ ...p, [key]: v }));
    setMarks((m) => (m ? marksAfterChange(m, key) : m));
    setFieldErrors((e) => errorsAfterChange(e, key));
    if (problems.length > 0) setProblems([]);
  };

  const changeMode = (mode: FoodMode) => {
    setForm((p) => switchFoodMode(p, mode));
    setFieldErrors((e) => errorsAfterChange(e, 'mode'));
    if (problems.length > 0) setProblems([]);
  };

  const basics = (
    <View style={[painterCardStyle('l1', scheme), styles.block]}>
      {BASICS.map((f) => (
        <View key={f.key} style={styles.field}>
          <Text style={font(700, 15)}>{f.label}</Text>
          <FoodInput
            testID={`custom-${f.key}`}
            accessibilityLabel={f.label}
            value={form[f.key]}
            onChangeText={(v) => change(f.key, v)}
            placeholder={f.placeholder}
            wrapStyle={styles.flex}
            style={[font(500, 17), styles.input, fieldErrors[f.key] ? styles.inputError : null]}
          />
          {fieldErrors[f.key] ? (
            <ErrorText testID={`custom-${f.key}-error`} code="custom_food_invalid">
              {fieldErrors[f.key]}
            </ErrorText>
          ) : null}
        </View>
      ))}
    </View>
  );

  const natural = naturalSugar(form);
  const calories = calorieWarning(form);
  const { summary, calorieNote } = formNotes({ fields: fieldErrors, problems, calories, checked });

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          {/* The app's title cap: uncapped, the largest text broke it mid-word ("Creat / e a / food") and left the form a strip. */}
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {editId ? 'Edit food' : 'Create a food'}
          </Text>
          <CloseButton testID="custom-close" onPress={() => router.back()} />
        </View>
      }
      footer={<Button title={busy ? 'Saving…' : 'Save food'} onPress={() => void save()} disabled={busy || loading || !!loadError} testID="custom-save" />}
    >
      {loading ? <FoodSkeleton rows={5} /> : null}
      {loadError ? (
        <ErrorText testID="custom-load-error" code="food_open_failed">
          {loadError}
        </ErrorText>
      ) : null}
      {loading || loadError ? null : (
        <>
          {marks ? <LabelNote body={labelNote(marks)} scheme={scheme} /> : null}
          {!marks && barcode && labelPhoto ? (
            <Pressable onPress={() => router.replace({ pathname: '/food/label', params: { barcode, ...(params.day ? { day: params.day } : {}) } })} disabled={busy} accessibilityRole="button" testID="custom-label" style={({ pressed }) => pressed && { opacity: pressedOpacity }}>
              <AccentCard scheme={scheme} icon="camera" title="Photograph the label" line="Fills in the numbers. The photo stays on your phone." />
            </Pressable>
          ) : null}
          {basics}
          {marks ? (
            <LabelNumbersCard form={form} errors={fieldErrors} marks={marks} onChange={change} onBlur={() => setChecked(true)} onUnit={(u) => change('perUnit', u)} onPiece={(p) => change('piece', p)} onMode={changeMode} scheme={scheme} fontScale={fontScale} />
          ) : (
            <PerAmountCard form={form} errors={fieldErrors} onChange={change} onUnit={(u) => change('perUnit', u)} onPiece={(p) => change('piece', p)} onMode={changeMode} scheme={scheme} fontScale={fontScale} />
          )}
          <NutrientCards form={form} errors={fieldErrors} marks={marks ?? undefined} withoutMain={marks !== null} onChange={change} onBlur={() => setChecked(true)} natural={natural} scheme={scheme} moreOpen={moreOpen} onToggleMore={() => setMoreOpen((o) => !o)} fontScale={fontScale} />
          {canShare ? <ShareCard on={share} onToggle={() => setShare((v) => !v)} disabled={busy} /> : null}
        </>
      )}
      {summary ? (
        <ErrorText testID="custom-field-summary" code="custom_food_invalid">
          {summary}
        </ErrorText>
      ) : null}
      {calorieNote ? (
        <Text style={[font(500, 14), foodText.muted]} accessibilityLiveRegion="polite" testID="custom-calorie-warning">
          {calorieNote}
        </Text>
      ) : null}
      {problems.map((p) => (
        <ErrorText key={p} testID="custom-problem" code="custom_food_invalid">
          {p}
        </ErrorText>
      ))}
      {editId && !loading && !loadError ? <TextButton title="Delete food" destructive testID="custom-delete" onPress={confirmRemove} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  block: { gap: 10 },
  field: { gap: 6 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  inputError: { borderColor: palette.danger },
});

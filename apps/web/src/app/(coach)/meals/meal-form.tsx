'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  COACH_MEAL_LIMITS,
  COACH_MEAL_PHOTO_BUCKET,
  MACRO_KEYS,
  coachMealPhotoPaths,
  coachMealProblems,
  isAlreadyUploaded,
  parseMacroInput,
  type MacroKey,
  type MealMacros,
} from '@caltracker/shared';
import { Button, ButtonLink, ErrorText, PageHeader, PhoneActionBar, notAContact, errorFromText, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { PhotoError, compressPhoto } from '@/lib/image-resize';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { saveCoachMeal, type CoachMealInput } from './actions';
import { mealFormDirty, type MealFormSnapshot } from './form-dirty';
import { mealHref, mealInitial, mealsListHref } from './meal-labels';
import styles from './meals.module.css';

type StoredPhoto = { path: string; thumbPath: string; width: number; height: number; url: string | null };
export type MealFormValue = {
  id: string;
  name: string;
  macros: MealMacros;
  ingredients: string;
  howTo: string;
  photo: StoredPhoto | null;
};

const LABEL: Record<MacroKey, string> = { calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)' };
const toText = (n: number | null) => (n === null ? '' : String(n));

/** The saved meal as the form's fields hold it. */
const snapshotOf = (meal: MealFormValue): MealFormSnapshot => ({
  name: meal.name,
  macroText: { calories: toText(meal.macros.calories), protein: toText(meal.macros.protein), carbs: toText(meal.macros.carbs), fat: toText(meal.macros.fat) },
  ingredients: meal.ingredients,
  howTo: meal.howTo,
  photoPath: meal.photo?.path ?? null,
  newFile: false,
});

/** A field after the saved meal came back: what was typed since the save stays; an untouched field shows the saved value. */
const keepTyped = (now: string, sent: string, saved: string) => (now === sent ? saved : now);

async function sizeOf(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

type MealFormProps = {
  workspaceId: string;
  initial: MealFormValue;
  isNew: boolean;
  /** The saved meal's version (its updatedAt): when it changes, untouched fields take the saved values. */
  version: string;
  /** How often clients logged it (shown on the meal's own page). */
  logged: number;
  /** The meals search text (?q=) the form was opened with: ‹ Back and Cancel keep that search. */
  query: string;
};

/**
 * New or edit form for a shared meal (the same fields in the same order for both: name first). Save shows only when
 * something changed (UI rules §8), with "All changes saved" / "Unsaved changes"; on a phone it sits in the bottom
 * action bar. Removing a meal is on the meal's own page (⋯), never beside Save.
 *
 * A new photo is compressed in the browser (1600 px + 320 px thumbnail) and
 * uploaded to the meal's own files before saving; the files of a replaced or removed photo are deleted after.
 *
 * A save refreshes the page, which brings the saved meal back. The fields are not remounted for it: anything typed
 * since the save was sent stays.
 */
export function MealForm({
  workspaceId,
  initial,
  isNew,
  version,
  query,
}: MealFormProps) {
  const router = useRouter();
  // Back to the meal (or, for a new one, the list) with the coach's search kept. The search box beside the form (on a
  // wide page) can change the address after the page loaded, so a tap reads it from there.
  const backTo = (q: string | null) => (isNew ? mealsListHref(q) : mealHref(initial.id, q));
  const listHref = () => backTo(new URLSearchParams(window.location.search).get('q'));
  const [name, setName] = useState(initial.name);
  const [macroText, setMacroText] = useState<Record<MacroKey, string>>({
    calories: toText(initial.macros.calories),
    protein: toText(initial.macros.protein),
    carbs: toText(initial.macros.carbs),
    fat: toText(initial.macros.fat),
  });
  const [ingredients, setIngredients] = useState(initial.ingredients);
  const [howTo, setHowTo] = useState(initial.howTo);
  const [stored, setStored] = useState<StoredPhoto | null>(initial.photo);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  // What "unchanged" means for Cancel and ‹ Meals: the meal as opened, then as last saved. A save is on screen before
  // the page refresh brings the saved meal back, and leaving in between mustn't ask "Discard changes?".
  const [baseline, setBaseline] = useState<MealFormSnapshot>(() => snapshotOf(initial));
  const [savedFile, setSavedFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);

  // The saved meal came back. Waits for the save's answer, so that `baseline` is what was sent.
  const [seenVersion, setSeenVersion] = useState(version);
  if (version !== seenVersion && !pending) {
    const saved = snapshotOf(initial);
    setSeenVersion(version);
    setName(keepTyped(name, baseline.name, saved.name));
    setMacroText((now) => ({
      calories: keepTyped(now.calories, baseline.macroText.calories, saved.macroText.calories),
      protein: keepTyped(now.protein, baseline.macroText.protein, saved.macroText.protein),
      carbs: keepTyped(now.carbs, baseline.macroText.carbs, saved.macroText.carbs),
      fat: keepTyped(now.fat, baseline.macroText.fat, saved.macroText.fat),
    }));
    setIngredients(keepTyped(ingredients, baseline.ingredients, saved.ingredients));
    setHowTo(keepTyped(howTo, baseline.howTo, saved.howTo));
    // The photo too: one removed or picked since the save stays.
    if ((stored?.path ?? null) === baseline.photoPath && file === savedFile) {
      setStored(initial.photo);
      setFile(null);
      setPreview(null);
    }
    setSavedFile(null);
    setBaseline(saved);
  }
  const fileRef = useRef<HTMLInputElement>(null);

  // The local preview's link is freed when it is replaced and when the form goes away.
  const previewRef = useRef<string | null>(null);
  function pickFile(f: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = f ? URL.createObjectURL(f) : null;
    setFile(f);
    setPreview(previewRef.current);
  }
  useEffect(() => () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  const shownPhoto = file ? preview : stored?.url ?? null;
  const hasPhoto = file !== null || stored !== null;

  async function uploadNew(): Promise<CoachMealInput['photo']> {
    if (!file) return stored ? { path: stored.path, thumbPath: stored.thumbPath, width: stored.width, height: stored.height } : null;
    const c = await compressPhoto(file);
    const size = await sizeOf(c.full);
    const paths = coachMealPhotoPaths(workspaceId, initial.id, crypto.randomUUID(), c.ext);
    const supabase = createBrowserSupabase();
    for (const [path, blob] of [[paths.path, c.full], [paths.thumbPath, c.thumb]] as const) {
      const { error: upErr } = await supabase.storage.from(COACH_MEAL_PHOTO_BUCKET).upload(path, blob, { contentType: c.full.type, upsert: false });
      // A retry finds the file already there: each photo has its own name, so that is this same photo.
      if (upErr && !isAlreadyUploaded(upErr)) throw new PhotoError("Couldn't upload the photo. Please try again.");
    }
    return { path: paths.path, thumbPath: paths.thumbPath, width: size.width, height: size.height };
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problems = coachMealProblems({ name, ingredients, howTo });
    for (const k of MACRO_KEYS) {
      const r = parseMacroInput(k, macroText[k]);
      if ('error' in r) problems.push(r.error);
    }
    if (problems[0]) {
      setError(errorFromText(problems[0], 'meal_details_invalid'));
      return;
    }
    setPending(true);
    try {
      const photo = await uploadNew();
      const before = initial.photo ? [initial.photo.path, initial.photo.thumbPath] : [];
      const keep = new Set(photo ? [photo.path, photo.thumbPath] : []);
      const out = await saveCoachMeal({
        id: initial.id,
        name,
        calories: macroText.calories,
        protein: macroText.protein,
        carbs: macroText.carbs,
        fat: macroText.fat,
        ingredients,
        howTo,
        photo,
        dropPaths: before.filter((p) => !keep.has(p)),
      });
      if (!out.ok) {
        setError({ code: out.code });
        return;
      }
      setBaseline({ ...current, newFile: false });
      setSavedFile(file);
      // Replace: Back from the saved meal goes to the list, not to an empty New meal form. The search (?q=) is kept.
      if (isNew) {
        // Nothing left to lose: take the guard off before leaving the form.
        await guard.release();
        router.replace(mealHref(initial.id, new URLSearchParams(window.location.search).get('q')));
      } else router.refresh();
    } catch (err) {
      setError(err instanceof PhotoError ? errorFromText(err.message, 'meal_photo_failed') : { code: 'meal_save_failed' });
    } finally {
      setPending(false);
    }
  }

  const current: MealFormSnapshot = { name, macroText, ingredients, howTo, photoPath: stored?.path ?? null, newFile: file !== null && file !== savedFile };
  const dirty = mealFormDirty(baseline, current);

  // Unsaved changes: ‹ Back, the menu's links, the browser's Back and closing the tab all ask "Discard changes?" once.
  const guard = useUnsavedGuard(dirty, { parentHref: backTo(query) });

  /** Back without saving; asks first if anything was typed. */
  async function cancel() {
    if (!(await guard.confirm())) return;
    await guard.release();
    router.push(listHref());
  }

  const nameField = (
    <label className={styles.field}>
      <span className={styles.label}>Name</span>
      {/* A meal's name, not a person's: no contact AutoFill (see notAContact), autocorrect or spell-check. */}
      <input
        className={styles.input}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={COACH_MEAL_LIMITS.name + 10}
        required
        {...notAContact('meal-title')}
        autoCorrect="off"
        autoCapitalize="sentences"
        spellCheck={false}
      />
    </label>
  );

  const named = name.trim() !== '';
  const status = pending ? 'Saving…' : isNew ? null : dirty ? 'Unsaved changes' : 'All changes saved';

  return (
    <form className={styles.panel} aria-labelledby="meal-form-title" onSubmit={(e) => void save(e)} noValidate>
      <PageHeader
        className={styles.panelHeader}
        titleId="meal-form-title"
        title={isNew ? 'Quick recipe' : 'Edit meal'}
        subtitle={isNew ? 'Shared with all your clients.' : undefined}
        back={{
          href: backTo(query),
          label: isNew ? 'Recipes' : initial.name,
        }}
      />

      {nameField}

      <div className={styles.photoRow}>
        {shownPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview or a short-lived signed link
          <img src={shownPhoto} alt="Meal photo" className={styles.photo} />
        ) : isNew || !name.trim() ? (
          <span className={cx(styles.photo, styles.photoEmpty)} aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
          </span>
        ) : (
          <span className={cx(styles.photo, styles.photoInitial)} aria-hidden="true">
            {mealInitial(name)}
          </span>
        )}
        <div className={styles.photoSide}>
          <div className={styles.photoButtons}>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className={styles.fileInput}
              aria-label="Meal photo file"
              data-testid="coach-meal-photo-input"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                if (f) pickFile(f);
                e.target.value = '';
              }}
            />
            <Button variant="secondary" size="compact" onClick={() => fileRef.current?.click()} phSafe>
              {hasPhoto ? 'Change photo' : 'Add photo'}
            </Button>
            {hasPhoto ? (
              <Button
                variant="quiet"
                size="compact"
                phSafe
                onClick={() => {
                  pickFile(null);
                  setStored(null);
                }}
              >
                Remove photo
              </Button>
            ) : null}
          </div>
          <span className={styles.caption}>Optional. Clients see it when they log.</span>
        </div>
      </div>

      <div className={styles.macros}>
        {MACRO_KEYS.map((k) => (
          <label key={k} className={styles.field}>
            <span className={styles.macroLabel}>{LABEL[k]}</span>
            <input
              className={cx(styles.input, styles.macroInput)}
              inputMode="decimal"
              value={macroText[k]}
              onChange={(e) => setMacroText((t) => ({ ...t, [k]: e.target.value }))}
            />
          </label>
        ))}
      </div>

      <label className={styles.field}>
        <span className={styles.label}>Ingredients</span>
        <textarea className={styles.textarea} rows={4} value={ingredients} onChange={(e) => setIngredients(e.target.value)} maxLength={COACH_MEAL_LIMITS.ingredients} />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>How to make it</span>
        <textarea className={styles.textarea} rows={3} value={howTo} onChange={(e) => setHowTo(e.target.value)} maxLength={COACH_MEAL_LIMITS.howTo} />
      </label>

      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
      <PhoneActionBar status={status} label="Meal actions">
        {isNew || dirty ? (
          <Button variant="secondary" onClick={() => void cancel()} disabled={pending} phSafe>
            Cancel
          </Button>
        ) : (
          <ButtonLink href={backTo(query)} variant="secondary" phSafe>
            Done
          </ButtonLink>
        )}
        {isNew ? (
          <Button type="submit" pending={pending} disabled={!named} disabledReason="Give the meal a name first" phSafe>
            {pending ? 'Saving…' : 'Save recipe'}
          </Button>
        ) : dirty || pending ? (
          <Button type="submit" pending={pending} phSafe>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        ) : null}
      </PhoneActionBar>

      {guard.prompt}
    </form>
  );
}

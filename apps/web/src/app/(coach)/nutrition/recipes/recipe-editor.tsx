'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  MAX_RECIPE_CATEGORIES,
  RECIPE_CATEGORY_GROUPS,
  RECIPE_CATEGORY_LABELS,
  RECIPE_LIMITS,
  RECIPE_PHOTO_BUCKET,
  RECIPE_PHOTO_MAX_BYTES,
  coachMealPhotoPaths,
  emptyRecipeForm,
  type ErrorCode,
  ingredientGrams,
  isAlreadyUploaded,
  parseYield,
  recipeDraftTotals,
  recipeFormProblems,
  recipeSharedLabel,
  recipeWholeLine,
  scaleNutrients,
  servingChoices,
  type FoodHit,
  type LoggableFood,
  type RecipeForm,
  type RecipeFormIngredient,
  type RecipePhoto,
  type ShareClient,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, FilterChip, PageHeader, PainterCard, PhoneActionBar, SectionLabel, errorFromText, notAContact, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { PhotoError, compressPhoto } from '@/lib/image-resize';
import type { RecipeDetail } from '@/lib/recipes';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { NutritionTabs } from '../nutrition-tabs';
import styles from '../nutrition.module.css';
import { deleteRecipe, openUsdaIngredient, saveRecipe, searchIngredients } from './actions';
import { ShareDialog } from './share-dialog';

/** Only a local blob preview or an https link (the signed storage link) may reach the image tag. */
function safePhotoUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'blob:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

type StoredPhoto = RecipePhoto & { url: string | null };

async function sizeOf(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

const num = (n: number) => String(Math.round(n * 10) / 10);
const kcalText = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function formFrom(initial: RecipeDetail | null): RecipeForm {
  if (!initial) return emptyRecipeForm();
  return {
    name: initial.name,
    yieldServings: String(initial.yieldServings),
    cookedWeightG: initial.cookedWeightG === null ? '' : String(initial.cookedWeightG),
    howTo: initial.howTo,
    description: initial.description ?? '',
    categories: initial.categories,
    prepMinutes: initial.prepMinutes === null ? '' : String(initial.prepMinutes),
    cookMinutes: initial.cookMinutes === null ? '' : String(initial.cookMinutes),
    ingredients: initial.ingredients,
  };
}

const signature = (f: RecipeForm, photoPath: string | null, newFile: boolean) =>
  JSON.stringify([f.name, f.yieldServings, f.cookedWeightG, f.howTo, f.description, f.categories, f.prepMinutes, f.cookMinutes, f.ingredients.map((i) => [i.foodVersionId, i.servingLabel, i.quantity]), photoPath, newFile]);

/** A food as a new ingredient line: its first serving (else 100 g), amount 1. */
function lineFor(food: LoggableFood): RecipeFormIngredient {
  const first = servingChoices(food.snapshot.servings)[0];
  return { foodVersionId: food.versionId, snapshot: food.snapshot, servingLabel: first?.label ?? '100 g', quantity: 1 };
}

/**
 * The recipe builder (mockup 1): photo, name, servings and cooked weight, ingredients with live grams and kcal, how to
 * make it, and the per-serving card. For a saved recipe it also has the share section (mockup 2). Saving makes a new
 * version only when the numbers changed; meals clients already logged keep their numbers.
 */
export function RecipeEditor({
  workspaceId,
  recipeId,
  isNew,
  initial,
  clients,
  sharedAt,
  openShare = false,
}: {
  workspaceId: string;
  recipeId: string;
  isNew: boolean;
  initial: RecipeDetail | null;
  clients: ShareClient[];
  sharedAt: Record<string, string>;
  openShare?: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<RecipeForm>(() => formFrom(initial));
  const [stored, setStored] = useState<StoredPhoto | null>(initial?.photo ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [pending, setPending] = useState(false);
  const [baseline, setBaseline] = useState(() => signature(formFrom(initial), initial?.photo?.path ?? null, false));
  const [sharing, setSharing] = useState(openShare && !isNew);
  const [removing, setRemoving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const patch = (p: Partial<RecipeForm>) => setForm((f) => ({ ...f, ...p }));
  // Characters as the database counts them (code points), so an emoji counts once.
  const descriptionLength = Array.from(form.description).length;
  const setLine = (index: number, p: Partial<RecipeFormIngredient>) => setForm((f) => ({ ...f, ingredients: f.ingredients.map((l, i) => (i === index ? { ...l, ...p } : l)) }));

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

  const shownPhoto = safePhotoUrl(file ? preview : stored?.url ?? null);
  const hasPhoto = file !== null || stored !== null;
  const dirty = signature(form, stored?.path ?? null, file !== null) !== baseline;
  const guard = useUnsavedGuard(dirty, { parentHref: '/nutrition/recipes' });
  const totals = recipeDraftTotals(form);
  const per = totals?.perServing ?? null;

  async function uploadNew(): Promise<RecipePhoto | null> {
    if (!file) return stored ? { path: stored.path, thumbPath: stored.thumbPath, width: stored.width, height: stored.height } : null;
    const c = await compressPhoto(file, Infinity, RECIPE_PHOTO_MAX_BYTES);
    const size = await sizeOf(c.full);
    const paths = coachMealPhotoPaths(workspaceId, recipeId, crypto.randomUUID(), c.ext);
    const supabase = createBrowserSupabase();
    for (const [path, blob] of [[paths.path, c.full], [paths.thumbPath, c.thumb]] as const) {
      const { error: upErr } = await supabase.storage.from(RECIPE_PHOTO_BUCKET).upload(path, blob, { contentType: c.full.type, upsert: false });
      if (upErr && !isAlreadyUploaded(upErr)) throw new PhotoError("Couldn't upload the photo. Please try again.");
    }
    return { path: paths.path, thumbPath: paths.thumbPath, width: size.width, height: size.height };
  }

  /** Saves; true when it worked. `andShare` opens the share picker straight after. */
  async function save(andShare: boolean) {
    setError(null);
    const problems = recipeFormProblems(form);
    if (problems[0]) {
      setError(errorFromText(problems[0], 'recipe_details_invalid'));
      return;
    }
    setPending(true);
    try {
      const photo = await uploadNew();
      const before = initial?.photo ? [initial.photo.path, initial.photo.thumbPath] : [];
      const keep = new Set(photo ? [photo.path, photo.thumbPath] : []);
      const out = await saveRecipe({
        id: recipeId,
        name: form.name,
        yieldServings: form.yieldServings,
        cookedWeightG: form.cookedWeightG,
        howTo: form.howTo,
        description: form.description,
        categories: form.categories,
        prepMinutes: form.prepMinutes,
        cookMinutes: form.cookMinutes,
        ingredients: form.ingredients.map(({ foodVersionId, servingLabel, quantity }) => ({ foodVersionId, servingLabel, quantity })),
        photo,
        dropPaths: before.filter((p) => !keep.has(p)),
      });
      if (!out.ok) {
        setError({ code: out.code });
        return;
      }
      setBaseline(signature(form, photo?.path ?? null, false));
      await guard.release();
      if (isNew || andShare) router.replace(`/nutrition/recipes/${recipeId}${andShare ? '?share=1' : ''}`);
      else router.push(`/nutrition/recipes/${recipeId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof PhotoError ? errorFromText(err.message, 'recipe_photo_failed') : { code: 'recipe_save_failed' });
    } finally {
      setPending(false);
    }
  }

  async function cancel() {
    if (!(await guard.confirm())) return;
    await guard.release();
    router.push(isNew ? '/nutrition/recipes' : `/nutrition/recipes/${recipeId}`);
  }

  async function confirmRemove() {
    const out = await deleteRecipe(recipeId);
    if (!out.ok) return out.code;
    await guard.release();
    router.replace('/nutrition/recipes');
    router.refresh();
    return null;
  }

  const status = pending ? 'Saving…' : isNew ? null : dirty ? 'Unsaved changes' : 'All changes saved';
  const yieldN = parseYield(form.yieldServings);
  const sharedCount = clients.filter((c) => c.hasIt).length;

  return (
    <div className={styles.page}>
      <div className={cx(styles.inner, styles.narrow)}>
        <PageHeader title="Nutrition" titleAs="p" />
        <NutritionTabs current="recipes" />
        <form className={styles.form} aria-labelledby="recipe-title" onSubmit={(e) => { e.preventDefault(); void save(false); }} noValidate>
          <PageHeader titleId="recipe-title" title={isNew ? 'New recipe' : form.name.trim() || 'Recipe'} back={{ href: '/nutrition/recipes', label: 'Recipes' }} subtitle="Build a recipe once. Share it with the clients you pick." />

          <PainterCard variant="l1" className={styles.block}>
            <div className={styles.photoRow}>
              {shownPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview or a short-lived signed link
                <img src={shownPhoto} alt="Recipe photo" className={styles.photo} />
              ) : (
                <span className={cx(styles.photo, styles.photoEmpty)} aria-hidden="true">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                    <circle cx="12" cy="13" r="3.5" />
                  </svg>
                </span>
              )}
              <div className={styles.photoSide}>
                <div className={styles.photoButtons}>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className={styles.fileInput}
                    aria-label="Recipe photo file"
                    data-testid="recipe-photo-input"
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
                    <Button variant="quiet" size="compact" phSafe onClick={() => { pickFile(null); setStored(null); }}>
                      Remove photo
                    </Button>
                  ) : null}
                </div>
                <span className={styles.hint}>Compressed for you</span>
              </div>
            </div>
            <label className={styles.field}>
              <span className={styles.label}>Name</span>
              <input
                className={styles.input}
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                maxLength={RECIPE_LIMITS.nameMax + 10}
                data-testid="recipe-name"
                {...notAContact('recipe-title')}
                autoCorrect="off"
                autoCapitalize="sentences"
                spellCheck={false}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.labelRow}>
                <span className={styles.label}>Description (optional)</span>
                <span className={cx(styles.counter, descriptionLength > RECIPE_LIMITS.descriptionMax && styles.counterOver)} aria-live="polite" data-testid="recipe-description-count">
                  {descriptionLength}/{RECIPE_LIMITS.descriptionMax}
                </span>
              </span>
              <textarea
                className={styles.textarea}
                rows={3}
                value={form.description}
                onChange={(e) => patch({ description: e.target.value })}
                maxLength={RECIPE_LIMITS.descriptionMax}
                placeholder="A line or two clients see under the name"
                data-testid="recipe-description"
              />
            </label>
            <div className={styles.row2}>
              <label className={styles.field}>
                <span className={styles.label}>Servings it makes</span>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" value={form.yieldServings} onChange={(e) => patch({ yieldServings: e.target.value })} data-testid="recipe-yield" />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>Cooked weight (optional)</span>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" value={form.cookedWeightG} onChange={(e) => patch({ cookedWeightG: e.target.value })} placeholder="g" aria-describedby="cooked-hint" />
              </label>
            </div>
            <span id="cooked-hint" className={styles.hint}>Cooked weight is in grams (g).</span>
            <div className={styles.row2}>
              <label className={styles.field}>
                <span className={styles.label}>Prep time (optional)</span>
                <input className={cx(styles.input, styles.num)} inputMode="numeric" value={form.prepMinutes} onChange={(e) => patch({ prepMinutes: e.target.value })} placeholder="min" data-testid="recipe-prep" />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>Cook time (optional)</span>
                <input className={cx(styles.input, styles.num)} inputMode="numeric" value={form.cookMinutes} onChange={(e) => patch({ cookMinutes: e.target.value })} placeholder="min" data-testid="recipe-cook" />
              </label>
            </div>
            <div className={styles.field} role="group" aria-label="Categories">
              <span className={styles.label}>Category</span>
              {RECIPE_CATEGORY_GROUPS.map((g) => (
                <div key={g.key} className={styles.field} role="group" aria-label={g.label}>
                  <span className={styles.hint}>{g.label}</span>
                  <div className={styles.chips}>
                    {g.categories.map((c) => {
                      const on = form.categories.includes(c);
                      const full = !on && form.categories.length >= MAX_RECIPE_CATEGORIES;
                      return (
                        <FilterChip
                          key={c}
                          selected={on}
                          aria-disabled={full || undefined}
                          onClick={() => {
                            if (!full) patch({ categories: on ? form.categories.filter((x) => x !== c) : [...form.categories, c] });
                          }}
                          data-testid={`recipe-category-${c}`}
                        >
                          {RECIPE_CATEGORY_LABELS[c]}
                        </FilterChip>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </PainterCard>

          <PainterCard variant="l1" className={styles.block}>
            <SectionLabel>Ingredients</SectionLabel>
            <IngredientSearch disabled={form.ingredients.length >= RECIPE_LIMITS.ingredientsMax} onPick={(food) => setForm((f) => ({ ...f, ingredients: [...f.ingredients, lineFor(food)] }))} />
            {form.ingredients.length > 0 ? (
              <ul className={styles.ingredients} aria-label="Ingredients in this recipe">
                {form.ingredients.map((ing, i) => {
                  const grams = ingredientGrams(ing);
                  const choices = servingChoices(ing.snapshot.servings);
                  return (
                    <li key={`${ing.foodVersionId}-${i}`} className={styles.ingredient} data-testid="recipe-ingredient">
                      <span className={styles.ingredientName}>{ing.snapshot.name}</span>
                      <input
                        className={cx(styles.input, styles.num)}
                        inputMode="decimal"
                        aria-label={`Amount of ${ing.snapshot.name}`}
                        value={String(ing.quantity)}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(',', '.'));
                          if (e.target.value === '' || Number.isFinite(n)) setLine(i, { quantity: e.target.value === '' ? 0 : n });
                        }}
                      />
                      <select className={cx(styles.input, styles.serving)} aria-label={`Serving of ${ing.snapshot.name}`} value={ing.servingLabel} onChange={(e) => setLine(i, { servingLabel: e.target.value })}>
                        {choices.map((c) => (
                          <option key={c.label} value={c.label}>{c.label}</option>
                        ))}
                      </select>
                      <span className={styles.ingredientNum}>{num(grams)} g · {kcalText(scaleNutrients(ing.snapshot.per100g, grams).kcal)} kcal</span>
                      <Button variant="quiet" size="compact" aria-label={`Remove ${ing.snapshot.name}`} onClick={() => setForm((f) => ({ ...f, ingredients: f.ingredients.filter((_, k) => k !== i) }))}>
                        ×
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.hint}>Search foods to add. Your own foods come first.</p>
            )}
          </PainterCard>

          <PainterCard variant="l1" className={styles.block}>
            <label className={styles.field}>
              <SectionLabel as="p">How to make it</SectionLabel>
              <textarea className={styles.textarea} rows={5} value={form.howTo} onChange={(e) => patch({ howTo: e.target.value })} maxLength={RECIPE_LIMITS.howToMax} aria-label="How to make it" />
            </label>
          </PainterCard>

          <PainterCard variant="hero" className={styles.block} aria-label="Per serving" data-testid="recipe-per-serving">
            <SectionLabel>Per serving</SectionLabel>
            <dl className={styles.stats}>
              <div className={cx(styles.stat, styles.kcal)}>
                <dt>kcal</dt>
                <dd data-testid="recipe-kcal">{per ? kcalText(per.kcal) : '–'}</dd>
              </div>
              <div className={styles.stat}><dt>Protein</dt><dd>{per ? `${num(per.protein)} g` : '–'}</dd></div>
              <div className={styles.stat}><dt>Carbs</dt><dd>{per ? `${num(per.carbs)} g` : '–'}</dd></div>
              <div className={styles.stat}><dt>Fat</dt><dd>{per ? `${num(per.fat)} g` : '–'}</dd></div>
              <div className={styles.stat}><dt>Fibre</dt><dd>{per ? `${num(per.fiber)} g` : '–'}</dd></div>
              <div className={cx(styles.stat, styles.kcal)}><dt>Weight of one serving</dt><dd>{totals ? `${num(totals.gramsPerServing)} g` : '–'}</dd></div>
            </dl>
            {totals && yieldN ? <p className={cx(styles.hint, styles.num)}>{recipeWholeLine({ kcal: totals.total.kcal, grams: totals.totalGrams, servings: yieldN })}</p> : null}
            <p className={styles.hint}>Saving makes a new version. Meals clients already logged keep their numbers.</p>
          </PainterCard>

          {!isNew ? (
            <PainterCard variant="l1" className={styles.block} aria-label="Sharing">
              <SectionLabel>Sharing</SectionLabel>
              <p className={styles.hint} data-testid="recipe-shared-label">{recipeSharedLabel(sharedCount)}</p>
              <div className={styles.footerRow} style={{ justifyContent: 'flex-start' }}>
                <Button variant="secondary" onClick={() => setSharing(true)} disabled={dirty} disabledReason="Save your changes first" phSafe>
                  Share with clients
                </Button>
              </div>
            </PainterCard>
          ) : null}

          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          <PhoneActionBar status={status} label="Recipe actions">
            <Button variant="secondary" onClick={() => void cancel()} disabled={pending} phSafe>
              Cancel
            </Button>
            {isNew || dirty ? (
              <Button variant="secondary" onClick={() => void save(true)} pending={pending} phSafe>
                Save and share
              </Button>
            ) : null}
            {isNew || dirty || pending ? (
              <Button type="submit" pending={pending} phSafe>
                {pending ? 'Saving…' : 'Save recipe'}
              </Button>
            ) : null}
          </PhoneActionBar>
          {!isNew ? (
            <div className={styles.footerRow} style={{ justifyContent: 'flex-start' }}>
              <Button variant="quiet" onClick={() => setRemoving(true)} phSafe>
                Remove recipe
              </Button>
            </div>
          ) : null}
        </form>
        {guard.prompt}
        {sharing && initial ? (
          <ShareDialog
            recipeId={recipeId}
            recipeName={initial.name}
            kcalPerServing={initial.ingredients.length > 0 ? totals?.perServing.kcal ?? null : null}
            clients={clients}
            sharedAt={sharedAt}
            onClose={() => {
              setSharing(false);
              router.replace(`/nutrition/recipes/${recipeId}`);
              router.refresh();
            }}
          />
        ) : null}
        {removing ? <RemoveDialog name={form.name} onConfirm={confirmRemove} onClose={() => setRemoving(false)} /> : null}
      </div>
    </div>
  );
}

// ---- Ingredient search -------------------------------------------------------------------------------------------

function IngredientSearch({ onPick, disabled }: { onPick: (food: LoggableFood) => void; disabled: boolean }) {
  const [q, setQ] = useState('');
  const [foods, setFoods] = useState<LoggableFood[]>([]);
  const [usda, setUsda] = useState<FoodHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const text = q.trim();
    const mine = ++seq.current;
    if (text.length < 2) return () => {};
    const t = setTimeout(() => {
      setBusy(true);
      void searchIngredients(text).then((r) => {
        if (mine !== seq.current) return;
        setBusy(false);
        if (r.ok) {
          setFoods(r.foods);
          setUsda(r.usda);
          setError(null);
        } else setError(r.code);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  // Results of an older, longer search are hidden once the box is short again (nothing to reset in the effect).
  const active = q.trim().length >= 2;
  const shownFoods = active ? foods : [];
  const shownUsda = active ? usda : [];

  function chosen(food: LoggableFood) {
    onPick(food);
    setQ('');
  }
  async function chooseUsda(hit: FoodHit) {
    setBusy(true);
    const r = await openUsdaIngredient(hit.fdcId);
    setBusy(false);
    if (r.ok) chosen(r.food);
    else setError('ingredient_search_failed');
  }

  return (
    <div className={styles.field}>
      <input
        className={styles.input}
        type="search"
        role="searchbox"
        aria-label="Search foods to add"
        placeholder="Search foods to add"
        value={q}
        disabled={disabled}
        onChange={(e) => setQ(e.target.value)}
        data-testid="ingredient-search"
        {...notAContact('ingredient-search')}
        autoCorrect="off"
        spellCheck={false}
      />
      {error ? <ErrorText code={error} /> : null}
      {shownFoods.length + shownUsda.length > 0 ? (
        <ul className={styles.results} aria-label="Foods found" aria-busy={busy}>
          {shownFoods.map((f) => (
            <li key={f.versionId}>
              <button type="button" className={styles.result} onClick={() => chosen(f)} data-testid="ingredient-result">
                <span>{f.snapshot.name}{f.snapshot.brand ? `, ${f.snapshot.brand}` : ''}</span>
                <span className={cx(styles.hint, styles.num)}>{kcalText(f.snapshot.per100g.kcal)} kcal per 100 g</span>
              </button>
            </li>
          ))}
          {shownUsda.map((h) => (
            <li key={h.fdcId}>
              <button type="button" className={styles.result} onClick={() => void chooseUsda(h)} data-testid="ingredient-result">
                <span>{h.name}{h.brand ? `, ${h.brand}` : ''}</span>
                <span className={cx(styles.hint, styles.num)}>{kcalText(h.kcal)} kcal per 100 g</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ---- Remove --------------------------------------------------------------------------------------------------------

export function RemoveDialog({ name, onConfirm, onClose }: { name: string; onConfirm: () => Promise<ErrorCode | null>; onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState<ErrorCode | null>(null);
  return (
    <AdaptiveDialog
      historyId="remove-recipe"
      title="Remove this recipe?"
      titleSafe
      role="alertdialog"
      describedBy="remove-recipe-text"
      busy={pending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending} phSafe>Cancel</Button>
          <Button
            variant="danger"
            pending={pending}
            phSafe
            onClick={() => {
              setPending(true);
              void onConfirm().then((c) => {
                setPending(false);
                if (c) setCode(c);
              });
            }}
          >
            Remove recipe
          </Button>
        </>
      }
    >
      <p id="remove-recipe-text" className={styles.hint}>
        {name.trim() || 'This recipe'} disappears for every client who has it. Meals they already logged keep their numbers.
      </p>
      {code ? <ErrorText code={code} /> : null}
    </AdaptiveDialog>
  );
}

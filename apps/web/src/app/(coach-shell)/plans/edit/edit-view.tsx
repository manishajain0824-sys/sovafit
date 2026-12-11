'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import type { PlanAccent, PlanDoc, PlanEmphasis, SavedPlan } from '@caltracker/shared';
import { Button, ButtonLink, ErrorText, PageHeader } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import {
  ACCENTS,
  EMPHASES,
  PLAN_LIMITS,
  STALE_PLAN_MESSAGE,
  StalePlanError,
  centsToInput,
  dropFrequency,
  frequenciesOf,
  isDirty,
  moveItem,
  normalizePlan,
  parsePriceToCents,
  removePackage,
  savePlan,
  setPrice,
  updateFeatures,
  updatePackage,
  validatePlan,
  type Problem,
} from '@/lib/coaching-plans/edit';
import { ListSkeleton } from '../../shell-skeleton';
import { PackageCard } from '../stage';
import { useSavedPlan } from '../use-saved-plan';
import stage from '../plans-stage.module.css';
import { IconPicker } from './icon-picker';
import { SortableList } from './sortable-list';
import styles from './editor.module.css';

const ACCENT_LABEL: Record<PlanAccent, string> = { copper: 'Copper', pine: 'Pine', cream: 'Cream' };
const SWATCH: Record<PlanAccent, 'swCopper' | 'swPine' | 'swCream'> = { copper: 'swCopper', pine: 'swPine', cream: 'swCream' };
const EMPHASIS_LABEL: Record<PlanEmphasis, string> = { quiet: 'Understated', outline: 'Outline', glow: 'Glow' };

/** A labelled text input or textarea with its message and character count. Everything typed is rendered as text by React. */
function Field({ label, value, max, error, multiline, onChange }: { label: string; value: string; max: number; error?: string | undefined; multiline?: boolean; onChange: (v: string) => void }) {
  const id = useId();
  const common = { id, value, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-e` : undefined, className: styles.input, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        <span>{label}</span>
        <span className={styles.muted}>
          {[...value].length}/{max}
        </span>
      </label>
      {multiline ? <textarea rows={2} {...common} /> : <input type="text" {...common} />}
      {error ? (
        <p id={`${id}-e`} className={styles.fieldError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The price boxes of one package: one row per training option, one box per weekly frequency. Empty means no price. */
function PriceGrid({ doc, packageId, text, bad, onText }: { doc: PlanDoc; packageId: string; text: Record<string, string>; bad: Set<string>; onText: (optionId: string, perWeek: number, value: string) => void }) {
  const freqs = frequenciesOf(doc);
  const shown = (optionId: string, perWeek: number) => {
    const k = `${packageId}:${optionId}:${perWeek}`;
    if (k in text) return text[k]!;
    const row = doc.prices.find((p) => p.package_id === packageId && p.option_id === optionId && p.sessions_per_week === perWeek);
    return row ? centsToInput(row.price_cents) : '';
  };
  return (
    <div className={styles.priceWrap}>
      <table className={styles.prices}>
        <thead>
          <tr>
            <th scope="col">Per session</th>
            {freqs.map((f) => (
              <th key={f} scope="col">
                {f}× / week
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {doc.options.map((o) => (
            <tr key={o.id}>
              <th scope="row">
                {o.code} <span className={styles.muted}>{o.label}</span>
              </th>
              {freqs.map((f) => {
                const k = `${packageId}:${o.id}:${f}`;
                return (
                  <td key={f}>
                    <input
                      className={cx(styles.input, styles.priceInput)}
                      inputMode="decimal"
                      aria-label={`${o.code} price, ${f} per week`}
                      aria-invalid={bad.has(k) ? true : undefined}
                      placeholder="–"
                      value={shown(o.id, f)}
                      onChange={(e) => onText(o.id, f, e.target.value)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The editor itself (a pure view of a saved plan: all state is local until Save). */
export function Editor({ saved, onSave, onReload }: { saved: SavedPlan; onSave: (revision: number, doc: PlanDoc) => Promise<SavedPlan>; onReload: () => void }) {
  const [base, setBase] = useState(saved);
  const [draft, setDraft] = useState<PlanDoc>(saved.doc);
  const [selected, setSelected] = useState(saved.doc.packages[0]!.id);
  const [priceText, setPriceText] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'stale'>('idle');
  const [attempted, setAttempted] = useState(false);

  const badPrices = useMemo(() => new Set(Object.entries(priceText).filter(([, v]) => v.trim() !== '' && parsePriceToCents(v) === null).map(([k]) => k)), [priceText]);
  const problems = useMemo(() => validatePlan(normalizePlan(draft)), [draft]);
  const problemAt = (path: string): string | undefined => problems.find((p: Problem) => p.path === path)?.message;
  const dirty = isDirty(base.doc, draft) || badPrices.size > 0;
  const pkg = draft.packages.find((p) => p.id === selected) ?? draft.packages[0]!;
  const blocked = problems.length > 0 || badPrices.size > 0;

  // Unsaved-changes guard: closing the tab, and any in-app link while there are unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a || (a as HTMLAnchorElement).target === '_blank' || e.defaultPrevented) return;
      if (!window.confirm('You have unsaved changes. Leave without saving?')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  const edit = (next: PlanDoc) => {
    setDraft(next);
    if (state === 'saved') setState('idle');
  };

  function onPriceText(optionId: string, perWeek: number, value: string) {
    const key = `${pkg.id}:${optionId}:${perWeek}`;
    setPriceText((t) => ({ ...t, [key]: value }));
    const cents = value.trim() === '' ? null : parsePriceToCents(value);
    if (value.trim() === '' || cents !== null) edit(setPrice(draft, pkg.id, optionId, perWeek, cents));
  }
  function addPackage() {
    const id = crypto.randomUUID();
    edit({ ...draft, packages: [...draft.packages, { id, name: 'New package', subtitle: '', icon_key: 'star', includes_label: '', emphasis: 'quiet', features: [] }] });
    setSelected(id);
  }
  function addFeature() {
    edit(updateFeatures(draft, pkg.id, (fs) => [...fs, { id: crypto.randomUUID(), title: 'New feature', description: '', icon_key: 'star' }]));
  }
  function addFrequency() {
    const next = Math.max(...frequenciesOf(draft)) + 1;
    if (next > PLAN_LIMITS.frequencyMax) return;
    const first = draft.options[0];
    // A column exists once a price uses it: seed the first option with the 1x price so it is visible and editable.
    const one = draft.prices.find((p) => p.package_id === pkg.id && p.option_id === first?.id && p.sessions_per_week === 1);
    edit(first ? setPrice(draft, pkg.id, first.id, next, one?.price_cents ?? 0) : draft);
  }

  async function save() {
    setAttempted(true);
    if (blocked) return;
    setState('saving');
    try {
      const next = await onSave(base.revision, draft);
      setBase(next);
      setDraft(next.doc);
      setPriceText({});
      setState('saved');
      setAttempted(false);
    } catch (e) {
      setState(e instanceof StalePlanError ? 'stale' : 'failed');
    }
  }
  function discard() {
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    setDraft(base.doc);
    setPriceText({});
    setSelected(base.doc.packages[0]!.id);
    setState('idle');
    setAttempted(false);
  }

  const frequencies = frequenciesOf(draft);
  const preview = (
    <div className={cx(stage.stage, stage.embedded)} data-accent={draft.presentation.accent} aria-label="Live preview">
      <PackageCard pkg={normalizePlan(draft).packages.find((p) => p.id === pkg.id) ?? pkg} doc={draft} />
    </div>
  );

  return (
    <div className={styles.page}>
      <PageHeader title="Edit Coaching Plans" subtitle="Changes show in the preview. Present always shows the last saved version." />
      <div className={styles.bar} role="region" aria-label="Save">
        <span className={styles.status} aria-live="polite">
          {state === 'saving' ? 'Saving…' : state === 'saved' && !dirty ? 'Saved' : dirty ? 'Unsaved changes' : 'No changes'}
        </span>
        <ButtonLink href="/plans" variant="quiet" phSafe>
          Back
        </ButtonLink>
        <Button variant="secondary" onClick={discard} disabled={!dirty || state === 'saving'} phSafe>
          Discard
        </Button>
        <Button onClick={() => void save()} pending={state === 'saving'} disabled={!dirty} phSafe>
          Save
        </Button>
      </div>
      {state === 'stale' ? (
        <div className={styles.notice}>
          <ErrorText code="save_failed">{STALE_PLAN_MESSAGE}</ErrorText>
          <Button variant="secondary" onClick={onReload} phSafe>
            Reload latest
          </Button>
        </div>
      ) : null}
      {state === 'failed' ? <ErrorText code="save_failed" /> : null}
      {attempted && blocked ? <ErrorText code="field_required">Fix the highlighted fields, then save.</ErrorText> : null}

      <div className={styles.tabs} role="tablist" aria-label="Editor view">
        {(['edit', 'preview'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={cx(styles.tab, tab === t && styles.tabOn)} onClick={() => setTab(t)}>
            {t === 'edit' ? 'Edit' : 'Preview'}
          </button>
        ))}
      </div>

      <div className={styles.split}>
        <div className={cx(styles.form, tab === 'preview' && styles.hiddenNarrow)}>
          <section className={styles.section} aria-labelledby="pk-h">
            <h2 id="pk-h" className={styles.h}>
              Packages
            </h2>
            <SortableList items={draft.packages} label="Packages, in presentation order" nameOf={(i) => draft.packages[i]!.name || `package ${i + 1}`} onMove={(a, b) => edit({ ...draft, packages: moveItem(draft.packages, a, b) })}>
              {(i, c) => {
                const p = draft.packages[i]!;
                return (
                  <>
                    {c.handle}
                    <button type="button" className={cx(styles.pick, p.id === pkg.id && styles.pickOn)} aria-pressed={p.id === pkg.id} onClick={() => setSelected(p.id)}>
                      {p.name || 'Untitled'}
                    </button>
                    {c.moveUp}
                    {c.moveDown}
                  </>
                );
              }}
            </SortableList>
            <div className={styles.inline}>
              <Button variant="secondary" size="compact" onClick={addPackage} disabled={draft.packages.length >= PLAN_LIMITS.packages} phSafe>
                Add package
              </Button>
              <Button
                variant="danger"
                size="compact"
                onClick={() => {
                  if (!window.confirm(`Remove “${pkg.name}” and its prices?`)) return;
                  const next = removePackage(draft, pkg.id);
                  edit(next);
                  setSelected(next.packages[0]!.id);
                }}
                disabled={draft.packages.length <= 1}
                phSafe
              >
                Remove package
              </Button>
            </div>
          </section>

          <section className={styles.section} aria-labelledby="pd-h">
            <h2 id="pd-h" className={styles.h}>
              Package details
            </h2>
            <div className={styles.iconRow}>
              <IconPicker value={pkg.icon_key} label="Package icon" onChange={(k) => edit(updatePackage(draft, pkg.id, { icon_key: k }))} />
              <Field label="Name" value={pkg.name} max={PLAN_LIMITS.packageName} error={attempted ? problemAt(`pkg:${pkg.id}:name`) : undefined} onChange={(v) => edit(updatePackage(draft, pkg.id, { name: v }))} />
            </div>
            <Field label="Subtitle" value={pkg.subtitle} max={PLAN_LIMITS.subtitle} error={problemAt(`pkg:${pkg.id}:subtitle`)} onChange={(v) => edit(updatePackage(draft, pkg.id, { subtitle: v }))} />
            <Field label="Includes line (optional)" value={pkg.includes_label} max={PLAN_LIMITS.includesLabel} error={problemAt(`pkg:${pkg.id}:includes`)} onChange={(v) => edit(updatePackage(draft, pkg.id, { includes_label: v }))} />
            <div className={styles.field}>
              <span className={styles.label}>Card style</span>
              <div className={styles.seg} role="group" aria-label="Card style">
                {EMPHASES.map((e) => (
                  <button key={e} type="button" aria-pressed={pkg.emphasis === e} className={cx(styles.segBtn, pkg.emphasis === e && styles.segOn)} onClick={() => edit(updatePackage(draft, pkg.id, { emphasis: e }))}>
                    {EMPHASIS_LABEL[e]}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className={styles.section} aria-labelledby="ft-h">
            <h2 id="ft-h" className={styles.h}>
              Features of {pkg.name || 'this package'}
            </h2>
            <SortableList items={pkg.features} label="Features, in card order" nameOf={(i) => pkg.features[i]!.title || `feature ${i + 1}`} onMove={(a, b) => edit(updateFeatures(draft, pkg.id, (fs) => moveItem(fs, a, b)))}>
              {(i, c) => {
                const f = pkg.features[i]!;
                const set = (patch: Partial<typeof f>) => edit(updateFeatures(draft, pkg.id, (fs) => fs.map((x) => (x.id === f.id ? { ...x, ...patch } : x))));
                return (
                  <div className={styles.feature}>
                    <div className={styles.featureBar}>
                      {c.handle}
                      <IconPicker value={f.icon_key} label={`Icon for ${f.title || 'feature'}`} onChange={(k) => set({ icon_key: k })} />
                      <span className={styles.spacer} />
                      {c.moveUp}
                      {c.moveDown}
                      <button type="button" className={styles.iconBtn} aria-label={`Remove ${f.title || 'feature'}`} onClick={() => edit(updateFeatures(draft, pkg.id, (fs) => fs.filter((x) => x.id !== f.id)))}>
                        ✕
                      </button>
                    </div>
                    <Field label="Title" value={f.title} max={PLAN_LIMITS.featureTitle} error={attempted ? problemAt(`feature:${f.id}:title`) : undefined} onChange={(v) => set({ title: v })} />
                    <Field label="Description (optional)" multiline value={f.description} max={PLAN_LIMITS.featureDescription} error={problemAt(`feature:${f.id}:description`)} onChange={(v) => set({ description: v })} />
                  </div>
                );
              }}
            </SortableList>
            <div className={styles.inline}>
              <Button variant="secondary" size="compact" onClick={addFeature} disabled={pkg.features.length >= PLAN_LIMITS.features} phSafe>
                Add feature
              </Button>
            </div>
          </section>

          <section className={styles.section} aria-labelledby="pr-h">
            <h2 id="pr-h" className={styles.h}>
              Prices for {pkg.name || 'this package'}
            </h2>
            <p className={styles.muted}>Price per session. Equal prices across frequencies show as one price on the card; leave a box empty for no price.</p>
            <PriceGrid doc={draft} packageId={pkg.id} text={priceText} bad={badPrices} onText={onPriceText} />
            {badPrices.size > 0 ? <p className={styles.fieldError}>Enter prices as numbers, like 60 or 62.50.</p> : null}
            <div className={styles.inline}>
              <Button variant="secondary" size="compact" onClick={addFrequency} disabled={Math.max(...frequencies) >= PLAN_LIMITS.frequencyMax} phSafe>
                Add weekly frequency
              </Button>
              {frequencies.length > 2 ? (
                <Button variant="quiet" size="compact" onClick={() => edit(dropFrequency(draft, Math.max(...frequencies)))} phSafe>
                  Remove {Math.max(...frequencies)}× / week
                </Button>
              ) : null}
            </div>
            <h3 className={styles.h3}>Training options (all packages)</h3>
            {draft.options.map((o) => (
              <div key={o.id} className={styles.optRow}>
                <Field label="Code" value={o.code} max={PLAN_LIMITS.optionCode} error={problemAt(`option:${o.id}:code`)} onChange={(v) => edit({ ...draft, options: draft.options.map((x) => (x.id === o.id ? { ...x, code: v } : x)) })} />
                <Field label="Name" value={o.label} max={PLAN_LIMITS.optionLabel} error={problemAt(`option:${o.id}:label`)} onChange={(v) => edit({ ...draft, options: draft.options.map((x) => (x.id === o.id ? { ...x, label: v } : x)) })} />
              </div>
            ))}
          </section>

          <section className={styles.section} aria-labelledby="ac-h">
            <h2 id="ac-h" className={styles.h}>
              Accent colour
            </h2>
            <div className={styles.seg} role="group" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button key={a} type="button" aria-pressed={draft.presentation.accent === a} className={cx(styles.segBtn, draft.presentation.accent === a && styles.segOn)} onClick={() => edit({ ...draft, presentation: { ...draft.presentation, accent: a } })}>
                  <span className={cx(styles.swatch, stage[SWATCH[a]])} aria-hidden="true" />
                  {ACCENT_LABEL[a]}
                </button>
              ))}
            </div>
          </section>
        </div>
        <aside className={cx(styles.previewCol, tab === 'edit' && styles.hiddenNarrow)} aria-label="Preview">
          <h2 className={styles.h}>Preview</h2>
          {preview}
        </aside>
      </div>
    </div>
  );
}

/** /plans/edit: loads the saved plan, then edits it. Nothing is editable before there is a saved presentation. */
export function EditView() {
  const { state, supabase, coach } = useSavedPlan();
  if (state.kind === 'loading') return <ListSkeleton rows={3} />;
  if (!state.plan) {
    return (
      <div className={styles.page}>
        <PageHeader title="Edit Coaching Plans" />
        <p>
          There is no presentation to edit yet. <Link href="/plans">Start from the sample</Link> first.
        </p>
      </div>
    );
  }
  return (
    <Editor
      saved={state.plan}
      onSave={(revision, doc) => savePlan(supabase, coach.workspaceId, revision, doc)}
      onReload={() => window.location.reload()}
    />
  );
}

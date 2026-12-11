import type { PlanAccent, PlanDoc, PlanEmphasis, PlanFeature, PlanPackage, SavedPlan } from '@caltracker/shared';
import type { createBrowserSupabase } from '@/lib/supabase/client';

type Supabase = ReturnType<typeof createBrowserSupabase>;

/** The same limits as the database checks and the save RPC (supabase migration 20261210200000). */
export const PLAN_LIMITS = {
  packages: 8,
  features: 20,
  packageName: 40,
  subtitle: 60,
  includesLabel: 60,
  featureTitle: 60,
  featureDescription: 200,
  optionCode: 8,
  optionLabel: 40,
  frequencyMax: 7,
  maxPriceCents: 10_000_000,
} as const;

export const ACCENTS: readonly PlanAccent[] = ['copper', 'pine', 'cream'];
export const EMPHASES: readonly PlanEmphasis[] = ['quiet', 'outline', 'glow'];

/** Control characters and bidi overrides: refused by the database, so refused here first. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001F\u007F‪-‮⁦-⁩]/;

/** A new array with the item at `from` moved to `to` (both clamped); the same array when nothing moves. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (from < 0 || from >= list.length || from === target) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item!);
  return next;
}

/** "62.5" -> 6250; null for anything that is not 0 to 100000 with at most two decimals. */
export function parsePriceToCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, '');
  if (!/^\d{1,6}(\.\d{0,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents <= PLAN_LIMITS.maxPriceCents ? cents : null;
}

/** 6250 -> "62.50", 6000 -> "60". */
export function centsToInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** The weekly frequencies the price grid has columns for: every one used by a price, at least 1x and 2x. */
export function frequenciesOf(doc: Pick<PlanDoc, 'prices'>): number[] {
  return [...new Set([1, 2, ...doc.prices.map((p) => p.sessions_per_week)])].sort((a, b) => a - b);
}

/** Sets (or, with null, clears) one price. A package/option/frequency has at most one price. */
export function setPrice(doc: PlanDoc, packageId: string, optionId: string, perWeek: number, cents: number | null): PlanDoc {
  const rest = doc.prices.filter((p) => !(p.package_id === packageId && p.option_id === optionId && p.sessions_per_week === perWeek));
  return { ...doc, prices: cents === null ? rest : [...rest, { package_id: packageId, option_id: optionId, sessions_per_week: perWeek, price_cents: cents }] };
}

/** Removes a weekly frequency column from every price. */
export function dropFrequency(doc: PlanDoc, perWeek: number): PlanDoc {
  return { ...doc, prices: doc.prices.filter((p) => p.sessions_per_week !== perWeek) };
}

export function updatePackage(doc: PlanDoc, id: string, patch: Partial<Omit<PlanPackage, 'id' | 'features'>>): PlanDoc {
  return { ...doc, packages: doc.packages.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function updateFeatures(doc: PlanDoc, packageId: string, change: (features: PlanFeature[]) => PlanFeature[]): PlanDoc {
  return { ...doc, packages: doc.packages.map((p) => (p.id === packageId ? { ...p, features: change(p.features) } : p)) };
}

export function removePackage(doc: PlanDoc, id: string): PlanDoc {
  if (doc.packages.length <= 1) return doc;
  return { ...doc, packages: doc.packages.filter((p) => p.id !== id), prices: doc.prices.filter((p) => p.package_id !== id) };
}

export type Problem = { path: string; message: string };

/** Everything trimmed, as the database requires (a value must equal its btrim). */
export function normalizePlan(doc: PlanDoc): PlanDoc {
  return {
    ...doc,
    packages: doc.packages.map((p) => ({
      ...p,
      name: p.name.trim(),
      subtitle: p.subtitle.trim(),
      includes_label: p.includes_label.trim(),
      features: p.features.map((f) => ({ ...f, title: f.title.trim(), description: f.description.trim() })),
    })),
    options: doc.options.map((o) => ({ ...o, code: o.code.trim(), label: o.label.trim() })),
  };
}

function textProblems(path: string, label: string, value: string, min: number, max: number, out: Problem[]) {
  const v = value.trim();
  if (v.length < min) out.push({ path, message: `${label} is required.` });
  else if ([...v].length > max) out.push({ path, message: `${label} can be at most ${max} characters.` });
  else if (FORBIDDEN.test(v)) out.push({ path, message: `${label} has a character that is not allowed.` });
}

/** What would stop a save, keyed by a path such as `pkg:<id>:name` or `feature:<id>:title`. Empty when the plan can be saved. */
export function validatePlan(doc: PlanDoc): Problem[] {
  const out: Problem[] = [];
  if (doc.packages.length < 1) out.push({ path: 'packages', message: 'Keep at least one package.' });
  if (doc.packages.length > PLAN_LIMITS.packages) out.push({ path: 'packages', message: `At most ${PLAN_LIMITS.packages} packages.` });
  for (const p of doc.packages) {
    textProblems(`pkg:${p.id}:name`, 'Package name', p.name, 1, PLAN_LIMITS.packageName, out);
    textProblems(`pkg:${p.id}:subtitle`, 'Subtitle', p.subtitle, 0, PLAN_LIMITS.subtitle, out);
    textProblems(`pkg:${p.id}:includes`, 'Includes line', p.includes_label, 0, PLAN_LIMITS.includesLabel, out);
    if (p.features.length > PLAN_LIMITS.features) out.push({ path: `pkg:${p.id}:features`, message: `At most ${PLAN_LIMITS.features} features per package.` });
    for (const f of p.features) {
      textProblems(`feature:${f.id}:title`, 'Feature title', f.title, 1, PLAN_LIMITS.featureTitle, out);
      textProblems(`feature:${f.id}:description`, 'Feature description', f.description, 0, PLAN_LIMITS.featureDescription, out);
    }
  }
  for (const o of doc.options) {
    textProblems(`option:${o.id}:code`, 'Option code', o.code, 1, PLAN_LIMITS.optionCode, out);
    textProblems(`option:${o.id}:label`, 'Option name', o.label, 1, PLAN_LIMITS.optionLabel, out);
  }
  for (const pr of doc.prices) {
    if (!Number.isInteger(pr.price_cents) || pr.price_cents < 0 || pr.price_cents > PLAN_LIMITS.maxPriceCents) {
      out.push({ path: `price:${pr.package_id}:${pr.option_id}:${pr.sessions_per_week}`, message: 'Price must be between 0 and 100,000.' });
    }
  }
  if (!ACCENTS.includes(doc.presentation.accent)) out.push({ path: 'accent', message: 'Pick one of the accent colours.' });
  return out;
}

/** True when the document differs from the saved one. */
export function isDirty(saved: PlanDoc, draft: PlanDoc): boolean {
  return JSON.stringify(saved) !== JSON.stringify(draft);
}

export class StalePlanError extends Error {
  constructor() {
    super('The presentation was changed on another device.');
    this.name = 'StalePlanError';
  }
}

export const STALE_PLAN_MESSAGE = 'This presentation was changed on another device. Reload to see the latest version (your unsaved edits here will be lost).';

/** Postgres 40001 is the save RPC's stale-revision error. */
export function isStaleRevision(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '40001';
}

/** Saves through the atomic RPC with the revision the draft was loaded at; returns the saved plan (new revision). Throws StalePlanError on 40001. */
export async function savePlan(supabase: Supabase, workspaceId: string, revision: number, doc: PlanDoc): Promise<SavedPlan> {
  const clean = normalizePlan(doc);
  const { data, error } = await supabase.rpc('save_coaching_presentation', { p_workspace: workspaceId, p_expected_revision: revision, p_doc: clean as never });
  if (error) {
    if (isStaleRevision(error)) throw new StalePlanError();
    throw error;
  }
  return { revision: data, doc: clean };
}

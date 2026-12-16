import { describe, expect, it } from 'vitest';
import { loadSavedPlan, saveNewPlan } from './data';

type Rows = Record<string, unknown[] | null>;
/** A minimal stand-in for the Supabase query builder: every filter returns the builder, awaiting it gives the table's rows. */
function fake(rows: Rows, rpc?: (name: string, args: unknown) => unknown) {
  const from = (table: string) => {
    const result = { data: rows[table] ?? [], error: null };
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'in', 'order']) b[m] = () => b;
    b.maybeSingle = () => Promise.resolve({ data: (rows[table] ?? [])[0] ?? null, error: null });
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
    return b;
  };
  return { from, rpc: (n: string, a: unknown) => Promise.resolve({ data: rpc?.(n, a) ?? 3, error: null }) } as never;
}

describe('loadSavedPlan', () => {
  it('is null when nothing is saved', async () => {
    expect(await loadSavedPlan(fake({ coaching_presentations: [] }), 'w')).toBeNull();
  });

  it('assembles the document, features under their package, without row ids of the database layer', async () => {
    const sb = fake({
      coaching_presentations: [{ id: 'p', revision: 4, brand_name: 'B', headline: 'A · B', subheading: '', footer_title: 'T', cta_label: '', contact_text: '', contact_url: null, logo_path: null, use_coach_photo: false, accent: 'copper', currency: 'USD' }],
      coaching_packages: [{ id: 'k1', name: 'One', subtitle: '', icon_key: 'crown', includes_label: '', emphasis: 'glow', position: 0 }],
      coaching_training_options: [{ id: 'o1', code: '1:1', label: 'Private', people: 1, position: 0 }],
      coaching_features: [
        { id: 'f1', package_id: 'k1', title: 'F', description: 'd', icon_key: 'star', position: 0 },
        { id: 'f2', package_id: 'other', title: 'X', description: '', icon_key: 'star', position: 0 },
      ],
      coaching_prices: [{ package_id: 'k1', option_id: 'o1', sessions_per_week: 1, price_cents: 6000 }],
    });
    const plan = await loadSavedPlan(sb, 'w');
    expect(plan?.revision).toBe(4);
    expect(plan?.doc.packages).toEqual([{ id: 'k1', name: 'One', subtitle: '', icon_key: 'crown', includes_label: '', emphasis: 'glow', features: [{ id: 'f1', title: 'F', description: 'd', icon_key: 'star' }] }]);
    expect(plan?.doc.prices).toHaveLength(1);
    expect(plan?.doc.presentation).not.toHaveProperty('revision');
  });
});

describe('saveNewPlan', () => {
  it('calls the save RPC at revision 0 for the workspace', async () => {
    let seen: unknown;
    const rev = await saveNewPlan(fake({}, (n, a) => ((seen = [n, a]), 1)), 'w1', { presentation: {} as never, packages: [], options: [], prices: [] });
    expect(rev).toBe(1);
    expect(seen).toMatchObject(['save_coaching_presentation', { p_workspace: 'w1', p_expected_revision: 0 }]);
  });
});

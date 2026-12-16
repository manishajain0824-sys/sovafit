import type { PlanDoc, SavedPlan } from '@caltracker/shared';
import type { createBrowserSupabase } from '@/lib/supabase/client';

type Supabase = ReturnType<typeof createBrowserSupabase>;

/**
 * The workspace's saved presentation, read in the browser with the coach's own token (row-level security limits it to
 * the workspace's coaches), or null when none is saved yet. Always the saved version: there is no draft state here.
 */
export async function loadSavedPlan(supabase: Supabase, workspaceId: string): Promise<SavedPlan | null> {
  const pres = await supabase
    .from('coaching_presentations')
    .select('id, revision, brand_name, headline, subheading, footer_title, cta_label, contact_text, contact_url, logo_path, use_coach_photo, accent, currency')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active')
    .is('deleted_at', null)
    .maybeSingle();
  if (pres.error) throw pres.error;
  if (!pres.data) return null;
  const { id, revision, ...presentation } = pres.data;
  const [pk, op] = await Promise.all([
    supabase.from('coaching_packages').select('id, name, subtitle, icon_key, includes_label, emphasis, position').eq('presentation_id', id).order('position'),
    supabase.from('coaching_training_options').select('id, code, label, people, position').eq('presentation_id', id).order('position'),
  ]);
  if (pk.error) throw pk.error;
  if (op.error) throw op.error;
  const ids = pk.data.map((p) => p.id);
  const [ft, pr] = ids.length
    ? await Promise.all([
        supabase.from('coaching_features').select('id, package_id, title, description, icon_key, position').in('package_id', ids).order('position'),
        supabase.from('coaching_prices').select('package_id, option_id, sessions_per_week, price_cents').in('package_id', ids),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (ft.error) throw ft.error;
  if (pr.error) throw pr.error;
  const doc: PlanDoc = {
    presentation: { ...presentation, accent: presentation.accent as PlanDoc['presentation']['accent'] },
    packages: pk.data.map((p) => ({
      id: p.id,
      name: p.name,
      subtitle: p.subtitle,
      icon_key: p.icon_key,
      includes_label: p.includes_label,
      emphasis: p.emphasis as PlanDoc['packages'][number]['emphasis'],
      features: ft.data.filter((f) => f.package_id === p.id).map((f) => ({ id: f.id, title: f.title, description: f.description, icon_key: f.icon_key })),
    })),
    options: op.data.map((o) => ({ id: o.id, code: o.code, label: o.label, people: o.people })),
    prices: pr.data,
  };
  return { revision, doc };
}

/** First save (revision 0): used by "Start from sample". Returns the new revision. */
export async function saveNewPlan(supabase: Supabase, workspaceId: string, doc: PlanDoc): Promise<number> {
  const { data, error } = await supabase.rpc('save_coaching_presentation', { p_workspace: workspaceId, p_expected_revision: 0, p_doc: doc as never });
  if (error) throw error;
  return data;
}

import { cache } from 'react';
import { personNameKey, type AssessmentSlot, type CycleSummary } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadUnlinkedForms } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { formClientChoices, type FormClientChoice } from './forms/filled/actions';

// Reads for the Assessments section (AS2, AS3): every current client with their cycles, and what was done in person
// for people not linked yet (assessments and filled forms). All under the coach's session (RLS: the workspace's
// coaches only); the workspace id comes from requireCoach(), never the browser.

export type ClientAssessments = FormClientChoice & {
  cycles: CycleSummary[];
  /** Tests looked at / all, for a draft ("Started today · 3 of 8"). */
  draftProgress: { done: number; total: number } | null;
};

export type UnlinkedAssessment = { id: string; personName: string; assessedOn: string; status: 'draft' | 'done'; createdAt: string; pendingInviteId: string | null };

export const loadClientAssessments = cache(async (): Promise<ClientAssessments[]> => {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [clients, cycles, drafts] = await Promise.all([
    formClientChoices(),
    supabase
      .from('assessment_cycles')
      .select('id, number, client_id, assessments (id, slot, status, assessed_on, score, in_person)')
      .eq('workspace_id', workspaceId),
    supabase.from('assessments').select('id, client_id, assessment_tests (status)').eq('workspace_id', workspaceId).eq('status', 'draft').not('client_id', 'is', null),
  ]);
  if (cycles.error) throw new Error(`Could not load assessments: ${cycles.error.message}`);
  if (drafts.error) throw new Error(`Could not load assessments: ${drafts.error.message}`);
  const byClient = new Map<string, CycleSummary[]>();
  for (const c of cycles.data) {
    const list = byClient.get(c.client_id) ?? [];
    list.push({
      id: c.id,
      number: c.number,
      assessments: c.assessments.map((a) => ({
        id: a.id,
        slot: a.slot as AssessmentSlot,
        status: a.status as 'draft' | 'done',
        assessedOn: a.assessed_on,
        score: a.score,
        inPerson: a.in_person,
      })),
    });
    byClient.set(c.client_id, list);
  }
  const progress = new Map(drafts.data.map((d) => [d.id, { done: d.assessment_tests.filter((t) => t.status !== 'pending').length, total: d.assessment_tests.length }]));
  return clients.map((c) => {
    const mine = byClient.get(c.id) ?? [];
    const draft = mine.flatMap((cy) => cy.assessments).find((a) => a.status === 'draft');
    return { ...c, cycles: mine, draftProgress: draft ? (progress.get(draft.id) ?? null) : null };
  });
});

export const loadUnlinkedAssessments = cache(async (): Promise<UnlinkedAssessment[]> => {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('assessments')
    .select('id, person_name, assessed_on, status, created_at, pending_invite_id')
    .eq('workspace_id', workspaceId)
    .is('client_id', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load in-person assessments: ${error.message}`);
  return data.map((a) => ({
    id: a.id,
    personName: a.person_name ?? 'Someone',
    assessedOn: a.assessed_on,
    status: a.status as 'draft' | 'done',
    createdAt: a.created_at,
    pendingInviteId: a.pending_invite_id,
  }));
});

/** A person not linked yet, with everything saved under their name (AS3 note 3: one row per person, not per item). */
export type InPersonGroup = {
  key: string;
  name: string;
  assessments: { id: string; assessedOn: string; status: 'draft' | 'done' }[];
  forms: { id: string; name: string; createdAt: string; status: string }[];
  /** The newest thing saved, for the order (newest first). */
  latest: string;
};

export const loadInPersonGroups = cache(async (): Promise<InPersonGroup[]> => {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [assessments, forms] = await Promise.all([loadUnlinkedAssessments(), loadUnlinkedForms(supabase, workspaceId)]);
  const groups = new Map<string, InPersonGroup>();
  const group = (name: string) => {
    const key = personNameKey(name) || name;
    const g = groups.get(key) ?? { key, name, assessments: [], forms: [], latest: '' };
    groups.set(key, g);
    return g;
  };
  for (const a of assessments) {
    const g = group(a.personName);
    g.assessments.push({ id: a.id, assessedOn: a.assessedOn, status: a.status });
    if (a.createdAt > g.latest) g.latest = a.createdAt;
  }
  for (const f of forms) {
    if (!f.personName) continue;
    const g = group(f.personName);
    g.forms.push({ id: f.id, name: f.name, createdAt: f.createdAt, status: f.status });
    if (f.createdAt > g.latest) g.latest = f.createdAt;
  }
  return [...groups.values()].sort((a, b) => b.latest.localeCompare(a.latest));
});

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssessmentSlot, CycleSummary, Database } from '@caltracker/shared';

// Assessment reads that take the Supabase client and the workspace as arguments, so the server pages
// (app/(coach)/assessments/data.ts, under requireCoach) and the browser (Home, a coach shell page: lib/home-data.ts)
// run the same queries. Everything goes through the caller's own session: RLS limits it to the workspace's coaches.

type Supabase = SupabaseClient<Database>;

/** A current client as the form and assessment pickers list them. */
export type FormClientChoice = { id: string; firstName: string; lastName: string; joinedAt: string };

export type ClientAssessments = FormClientChoice & {
  cycles: CycleSummary[];
  /** Tests looked at / all, for a draft ("Started today · 3 of 8"). */
  draftProgress: { done: number; total: number } | null;
};

export type UnlinkedAssessment = { id: string; personName: string; assessedOn: string; status: 'draft' | 'done'; createdAt: string; pendingInviteId: string | null };

/** Every current client of the workspace (a removed client is no longer a member), by name. */
export async function readFormClientChoices(supabase: Supabase, workspaceId: string): Promise<FormClientChoice[]> {
  const members = await supabase.from('workspace_members').select('user_id, created_at').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  if (members.data.length === 0) return [];
  const profiles = await supabase.from('profiles').select('id, first_name, last_name, full_name').in('id', members.data.map((m) => m.user_id));
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const joined = new Map(members.data.map((m) => [m.user_id, m.created_at]));
  return profiles.data
    .map((p) => {
      const [first, ...rest] = (p.full_name ?? '').trim().split(/\s+/);
      return {
        id: p.id,
        firstName: p.first_name?.trim() || first || 'Client',
        lastName: p.last_name?.trim() || rest.join(' '),
        joinedAt: joined.get(p.id) ?? '',
      };
    })
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}

/** Every current client with their assessment cycles, and how far a draft has got (AS2). */
export async function readClientAssessments(supabase: Supabase, workspaceId: string): Promise<ClientAssessments[]> {
  const [clients, cycles, drafts] = await Promise.all([
    readFormClientChoices(supabase, workspaceId),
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
}

/** Assessments done in person for someone not linked to a client yet (AS3), newest first. */
export async function readUnlinkedAssessments(supabase: Supabase, workspaceId: string): Promise<UnlinkedAssessment[]> {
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
}

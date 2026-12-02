import { cache } from 'react';
import { personNameKey } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadUnlinkedForms } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { readClientAssessments, readUnlinkedAssessments, type ClientAssessments, type UnlinkedAssessment } from '@/lib/assessment-reads';

// Reads for the Assessments section (AS2, AS3): every current client with their cycles, and what was done in person
// for people not linked yet (assessments and filled forms). All under the coach's session (RLS: the workspace's
// coaches only); the workspace id comes from requireCoach(), never the browser. The queries live in
// lib/assessment-reads.ts, which Home (a coach shell page, read in the browser) shares.

export type { ClientAssessments, UnlinkedAssessment };

export const loadClientAssessments = cache(async (): Promise<ClientAssessments[]> => {
  const { workspaceId } = await requireCoach();
  return readClientAssessments(await createServerSupabase(), workspaceId);
});

export const loadUnlinkedAssessments = cache(async (): Promise<UnlinkedAssessment[]> => {
  const { workspaceId } = await requireCoach();
  return readUnlinkedAssessments(await createServerSupabase(), workspaceId);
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

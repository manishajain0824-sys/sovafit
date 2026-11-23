import 'server-only';
import { formMinutes, formOutline } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadClientForms, loadFormTemplates } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';

/** What both Forms tab pages need: the client's forms and the coach's templates (for Send form). */
export async function loadFormsTab(clientId: string) {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [forms, templates] = await Promise.all([loadClientForms(supabase, workspaceId, clientId), loadFormTemplates(supabase, workspaceId)]);
  const sendable = templates
    .filter((t) => t.doc)
    .map((t) => ({ id: t.id, name: t.name, outline: t.doc ? `${formOutline(t.doc)} · about ${formMinutes(t.doc)} min` : null }));
  return { workspaceId, supabase, forms, templates: sendable };
}

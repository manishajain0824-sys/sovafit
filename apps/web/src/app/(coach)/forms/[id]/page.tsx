import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { loadFormTemplate } from '@/lib/forms';
import { createServerSupabase } from '@/lib/supabase/server';
import { FormBuilder } from './builder';

export const metadata: Metadata = { title: 'Form · Library' };

/** The form builder (boards QN2–QN4): sections and questions of one questionnaire, saved as the coach goes. */
export default async function FormBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId } = await requireCoach();
  const { id } = await params;
  const supabase = await createServerSupabase();
  const template = await loadFormTemplate(supabase, workspaceId, id);
  if (!template) notFound();
  if (!template.doc) throw new Error('This form was saved in a newer format. Reload the page.');
  return <FormBuilder key={template.id} id={template.id} initialName={template.name} initialDoc={template.doc} initialSavedAt={template.updatedAt} />;
}

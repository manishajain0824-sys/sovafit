import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { loadFillingForm } from '@/lib/forms';
import { getClient } from '@/lib/page-data';
import { createServerSupabase } from '@/lib/supabase/server';
import { formClientChoices } from '../actions';
import { FilledDone } from './filled-done';
import { FillView } from './fill-view';

export const metadata: Metadata = { title: 'Filling in · Forms' };

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** A form the coach fills in himself (board QN9), or a finished Not linked one to read and add to a client (QN10). */
export default async function FilledFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId } = await requireCoach();
  const { id } = await params;
  const supabase = await createServerSupabase();
  const form = await loadFillingForm(supabase, workspaceId, id);
  if (!form) notFound();
  const client = form.clientId ? await getClient(form.clientId) : null;
  if (form.status === 'submitted' && client) redirect(`/clients/${client.id}/forms/${form.id}`);
  if (!form.doc) throw new Error('This form was saved in a newer format. Reload the page.');
  const name = client?.name ?? form.personName ?? 'Client';
  if (form.status === 'submitted') {
    return <FilledDone formId={form.id} name={form.name} personName={name} createdAt={form.createdAt} doc={form.doc} answers={form.answers} clients={await formClientChoices()} />;
  }
  return (
    <FillView
      key={form.id}
      formId={form.id}
      name={form.name}
      doc={form.doc}
      initialAnswers={form.answers}
      initialProgress={form.progress}
      person={{ name, initials: initialsOf(name), linked: client !== null }}
      backHref={client ? `/clients/${client.id}/forms` : '/assessments/forms?view=filled'}
      backLabel={client ? client.firstName : 'Forms'}
    />
  );
}

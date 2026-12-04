import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { compareByLastName } from '@caltracker/shared';
import { PageHeader } from '@/components/ui';
import type { ComboClient } from '@/components/client-combobox/client-combobox';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { BodyFatCalculator } from '../body-fat-calculator';
import { Vo2MaxCalculator } from '../vo2-max-calculator';
import { calculatorBySlug, type CalculatorSlug } from '../registry';
import styles from '../calculators.module.css';

const FORMS: Record<CalculatorSlug, typeof BodyFatCalculator> = {
  'body-fat': BodyFatCalculator,
  'vo2-max': Vo2MaxCalculator,
};

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return { title: calculatorBySlug((await params).slug)?.name ?? 'Calculators' };
}

export default async function CalculatorPage({ params }: { params: Params }) {
  const calc = calculatorBySlug((await params).slug);
  if (!calc) notFound();
  const { workspaceId, units } = await requireCoach();
  // Current clients for "Save to a client" (a removed client is no longer a workspace member), names as on Clients.
  const supabase = await createServerSupabase();
  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  const ids = members.data?.map((m) => m.user_id) ?? [];
  const profiles = ids.length ? await supabase.from('profiles').select('id, first_name, last_name').in('id', ids) : { data: [] };
  const clients: ComboClient[] = (profiles.data ?? [])
    .map((p) => ({ id: p.id, firstName: p.first_name ?? '', lastName: p.last_name ?? '' }))
    .sort(compareByLastName);
  const Form = FORMS[calc.slug];
  return (
    <div className={styles.page}>
      <PageHeader title={calc.name} back={{ href: '/calculators', label: 'Calculators' }} subtitle={<span data-ph-safe="">{calc.sub}</span>} />
      <Form units={units} clients={clients} />
    </div>
  );
}

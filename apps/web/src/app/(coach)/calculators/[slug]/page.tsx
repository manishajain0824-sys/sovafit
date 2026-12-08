import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { compareByLastName } from '@caltracker/shared';
import { PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { requireCoach } from '@/lib/auth';
import { loadPausedIds } from '@/lib/billing';
import { loadBilling } from '@/lib/billing-read';
import { createServerSupabase } from '@/lib/supabase/server';
import { BodyFatCalculator } from '../body-fat-calculator';
import { MacroCalculator } from '../macro-calculator';
import { Vo2MaxCalculator } from '../vo2-max-calculator';
import { calculatorBySlug, type CalculatorSlug } from '../registry';
import type { ClientList } from '../save-to-client';
import styles from '../calculators.module.css';

const FORMS: Record<CalculatorSlug, typeof BodyFatCalculator> = {
  'body-fat': BodyFatCalculator,
  'vo2-max': Vo2MaxCalculator,
  macros: MacroCalculator,
};

type Params = Promise<{ slug: string }>;
type Search = Promise<{ client?: string | string[] }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return { title: calculatorBySlug((await params).slug)?.name ?? 'Calculators' };
}

export default async function CalculatorPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const calc = calculatorBySlug((await params).slug);
  const picked = (await searchParams).client;
  if (!calc) notFound();
  const { workspaceId, units } = await requireCoach();
  // Current clients for "Save to a client" (a removed client is no longer a workspace member), names as on Clients.
  // Paused clients (billing enforced) are left out: the database refuses a value for them.
  const supabase = await createServerSupabase();
  const [members, billing] = await Promise.all([
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'),
    loadBilling(supabase, workspaceId),
  ]);
  const [paused, profiles] = await Promise.all([
    loadPausedIds(supabase, workspaceId, billing),
    members.error || members.data.length === 0
      ? Promise.resolve({ data: [], error: members.error })
      : supabase.from('profiles').select('id, first_name, last_name').in('id', members.data.map((m) => m.user_id)),
  ]);
  const pausedIds = new Set(paused);
  // The clients' dates of birth, for their age when one is picked (only their coaches can read these).
  const births =
    members.error || members.data.length === 0
      ? { data: [] as { person_id: string; date_of_birth: string | null }[] }
      : await supabase.rpc('birth_dates', { p_people: members.data.map((m) => m.user_id) });
  const birthDates: Record<string, string> = {};
  for (const b of births.data ?? []) if (b.date_of_birth) birthDates[b.person_id] = b.date_of_birth;
  const clientList: ClientList = profiles.error
    ? { ok: false }
    : {
        ok: true,
        clients: profiles.data
          .filter((p) => !pausedIds.has(p.id))
          .map((p) => ({ id: p.id, firstName: p.first_name ?? '', lastName: p.last_name ?? '' }))
          .sort(compareByLastName),
        pausedLeftOut: pausedIds.size,
        birthDates,
      };
  const Form = FORMS[calc.slug];
  return (
    <div className={styles.page}>
      <PageHeader title={calc.name} back={{ href: '/calculators', label: 'Calculators' }} subtitle={<span data-ph-safe="">{calc.sub}</span>}
        action={<NotificationBell placement="phone" />}
      />
      {calc.slug === 'macros' ? (
        <MacroCalculator units={units} clientList={clientList} initialClientId={typeof picked === 'string' ? picked : null} />
      ) : (
        <Form units={units} clientList={clientList} />
      )}
    </div>
  );
}

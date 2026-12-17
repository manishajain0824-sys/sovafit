import { Card, Grid, LinkRow, NotBuilt, Tile } from '@/components/ds';
import { HealthCard } from '@/components/health-card';
import { PeopleSearch } from '@/components/people-search';
import { fromJson } from '@/lib/admin-data';
import { healthIsStale, type HealthRun } from '@/lib/health-checks';
import { loadPeople } from '@/lib/people';
import { roleAtLeast, type AdminRole } from '@/lib/roles';
import { createServerSupabase } from '@/lib/supabase/server';

/** The other role Homes. They show what exists today and say plainly what is not built. */

export async function SupportHome() {
  const people = await loadPeople();
  return (
    <>
      <Card title="Find a person" hero>
        <PeopleSearch people={people} />
        <LinkRow links={[{ href: '/clients', label: 'Clients' }, { href: '/coaches', label: 'Coaches' }, { href: '/logs', label: 'Invites and notifications' }]} />
      </Card>
      <Grid>
        <NotBuilt title="Notes">A notes box on each person.</NotBuilt>
        <NotBuilt title="Account-deletion requests">Who asked, when, and where it stands.</NotBuilt>
        <NotBuilt title="Community reports">Posts people reported, to read.</NotBuilt>
      </Grid>
    </>
  );
}

export function BillingHome({ role }: { role: AdminRole }) {
  return (
    <>
      {role === 'owner' ? (
        <Grid>
          <Tile label="Money" value="Not live yet" note="Billing is not switched on, so nobody is charged." />
        </Grid>
      ) : null}
      <Grid>
        <NotBuilt title="Free access and comp codes">Giving free months and sign-up codes.</NotBuilt>
        <NotBuilt title="Invoices, GST and export">For the accountant.</NotBuilt>
        <NotBuilt title="Promo codes and influencer statements">After payments go live.</NotBuilt>
      </Grid>
      <LinkRow links={[{ href: '/billing', label: 'Billing log' }]} />
    </>
  );
}

export function ContentHome() {
  return <NotBuilt title="Library">Counts, newest items, and hiding a wrong food, exercise or sticker.</NotBuilt>;
}

export function GrowthHome() {
  return <NotBuilt title="Referrals">Referral codes, who invited whom, and free months earned and used.</NotBuilt>;
}

export async function HealthHome({ role }: { role: AdminRole }) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_health_latest');
  const run = error ? null : fromJson<HealthRun>(data);
  return (
    <>
      <HealthCard run={run} stale={healthIsStale(run, new Date())} canRun={roleAtLeast(role, 'support')} />
      <LinkRow links={[{ href: '/logs', label: 'Logs' }, { href: '/audit', label: 'Audit log' }, ...(role === 'owner' ? [{ href: '/admins', label: 'Admins' }] : [])]} />
      <Grid>
        <NotBuilt title="App settings">Changing app settings here, with a code and a reason.</NotBuilt>
        <NotBuilt title="Email delivery and last backup">Whether emails arrive, and when the last backup ran.</NotBuilt>
      </Grid>
    </>
  );
}

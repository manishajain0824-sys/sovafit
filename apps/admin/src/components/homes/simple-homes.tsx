import { BarChart, Card, Grid, NotBuilt, Note, SampleBadge, Tile } from '@/components/ds';
import styles from '@/components/ds/ds.module.css';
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
        <Note>Type a name or email to open their page.</Note>
        <PeopleSearch people={people} />
      </Card>
      <Grid>
        <NotBuilt title="Notes">A notes box on each person. Until then, keep notes where you do today.</NotBuilt>
        <NotBuilt title="Account-deletion requests">Who asked, when, and where it stands. Until then, handle requests from the support email.</NotBuilt>
        <NotBuilt title="Community reports">Posts people reported, to read. Until then, coaches remove posts in their own community.</NotBuilt>
      </Grid>
    </>
  );
}

export function BillingHome({ role }: { role: AdminRole }) {
  return (
    <>
      <Card title="Money" hero>
        <p className={styles.word}>{role === 'owner' ? 'Not live yet' : 'Owners only'}</p>
        <Note>Billing is not switched on, so nobody is charged. Free-access dates are on each coach’s page.</Note>
      </Card>
      <Grid>
        <NotBuilt title="Free access and sign-up codes">Giving free months and sign-up codes. Until then, ask a developer to set free access for a coach.</NotBuilt>
        <NotBuilt title="Invoices, GST and export">For the accountant. Nothing to export until payments start.</NotBuilt>
        <NotBuilt title="Promo codes and influencer statements">After payments go live.</NotBuilt>
      </Grid>
    </>
  );
}

export function ContentHome() {
  return (
    <>
      <Card title="Library at a glance" hero>
        <SampleBadge />
        <Grid compact>
          <Tile label="Foods" value="1,240" />
          <Tile label="Exercises" value="312" />
          <Tile label="Stickers" value="48" />
        </Grid>
      </Card>
      <Grid>
        <NotBuilt title="Fixes">Hiding a wrong food, exercise or sticker. Until then, ask a developer to hide it.</NotBuilt>
        <NotBuilt title="Reported items">What people flagged as wrong, to check.</NotBuilt>
      </Grid>
    </>
  );
}

export function GrowthHome() {
  return (
    <>
      <Card title="Sign-ups over time" hero>
        <SampleBadge />
        <BarChart title="New sign-ups" points={[{ label: '3 weeks ago', value: 3 }, { label: '2 weeks ago', value: 6 }, { label: 'last week', value: 4 }, { label: 'this week', value: 8 }]} />
      </Card>
      <Grid>
        <NotBuilt title="Invites">How many invites were sent, opened and joined. This week’s counts are on Overview.</NotBuilt>
        <NotBuilt title="Referrals">Referral codes, who invited whom, and free months earned and used.</NotBuilt>
      </Grid>
    </>
  );
}

export async function HealthHome({ role }: { role: AdminRole }) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_health_latest');
  const run = error ? null : fromJson<HealthRun>(data);
  return (
    <>
      <HealthCard run={run} stale={healthIsStale(run, new Date())} canRun={roleAtLeast(role, 'support')} />
      <Grid>
        <NotBuilt title="App settings">Changing app settings here, with a code and a reason.</NotBuilt>
        <NotBuilt title="Email delivery and last backup">Whether emails arrive, and when the last backup ran.</NotBuilt>
      </Grid>
    </>
  );
}

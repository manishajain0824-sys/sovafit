import { Card, Grid, NotBuilt, Note, StatusPill } from '@/components/ds';
import styles from '@/components/ds/ds.module.css';
import { HealthCard } from '@/components/health-card';
import { PeopleSearch } from '@/components/people-search';
import { fromJson } from '@/lib/admin-data';
import { healthIsStale, type HealthRun } from '@/lib/health-checks';
import { trend, versus } from '@/lib/home';
import type { OwnerOverview } from '@/lib/owner-overview';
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
    <Grid>
      <NotBuilt title="Library counts">How many foods, exercises and stickers there are. Not built yet.</NotBuilt>
      <NotBuilt title="Fixes">Hiding a wrong food, exercise or sticker. Until then, ask a developer to hide it.</NotBuilt>
      <NotBuilt title="Reported items">What people flagged as wrong, to check.</NotBuilt>
    </Grid>
  );
}

const GROWTH_ROWS = [['New coaches', 'new_coaches'], ['Clients added', 'clients_added'], ['Invites sent', 'invites_sent'], ['Invites joined', 'invites_joined']] as const;

export async function GrowthHome() {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_owner_overview', { p_show_test: false });
  const growth = error ? null : fromJson<OwnerOverview>(data).growth;
  return (
    <>
      <Card title="This week compared with last week" hero>
        {growth ? (
          <ul className={styles.items}>
            {GROWTH_ROWS.map(([label, key]) => (
              <li key={key} className={styles.item}>
                <span className={styles.itemTitle}>{label}: {growth[key].this_week}</span>
                <StatusPill tone={trend(growth[key]).tone}>{trend(growth[key]).word}</StatusPill>
                <span className={styles.note}>{versus(growth[key])}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Note>The weekly figures could not be loaded. Reload the page to try again.</Note>
        )}
      </Card>
      <Grid>
        <NotBuilt title="Sign-ups over time">A history chart. Not built yet.</NotBuilt>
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

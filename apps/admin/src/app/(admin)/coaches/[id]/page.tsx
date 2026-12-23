import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import styles from '@/components/admin.module.css';
import { BillingCard } from '@/components/billing-card';
import { KpiTile } from '@/components/kpi-tile';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { requireAdmin } from '@/lib/admin';
import { UUID } from '@/lib/actions-shared';
import { fromJson, nameOr, replyTimeLabel, SIGNIN_METHOD_LABEL, type CoachSummary } from '@/lib/admin-data';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import { roleAtLeast } from '@/lib/roles';
import { createServerSupabase } from '@/lib/supabase/server';
import { ResetTwoStep } from './reset-two-step';

export const metadata: Metadata = { title: 'Coach' };

export default async function CoachPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createServerSupabase();
  const [summary, coaches, billing] = await Promise.all([
    supabase.rpc('admin_coach', { p_user_id: id }),
    supabase.rpc('admin_coaches'),
    loadBillingByWorkspace(supabase, admin.role),
  ]);
  if (summary.error) {
    if (summary.error.code === 'P0002') notFound();
    throw new Error(`Could not load the coach: ${summary.error.message}`);
  }
  const coach = fromJson<CoachSummary>(summary.data);
  if (coaches.error) throw new Error(`Could not load coaches: ${coaches.error.message}`);
  const memberships = coaches.data.filter((c) => c.user_id === id);
  const workspaces = memberships.map((c) => c.workspace_name);
  // Billing belongs to the workspace: one card per workspace this coach owns or works in.
  const billingCards = await Promise.all(
    memberships.map(async (m) => {
      // Billing is owner-only: the database refuses these reads for other roles, so they are not asked.
      if (!roleAtLeast(admin.role, 'owner')) return { workspaceId: m.workspace_id, workspaceName: m.workspace_name, paused: [], payments: [] };
      const [paused, payments] = await Promise.all([
        supabase.rpc('admin_billing_paused', { p_ws: m.workspace_id }),
        supabase.rpc('admin_billing_payments', { p_ws: m.workspace_id, p_limit: 20 }),
      ]);
      if (paused.error) throw new Error(`Could not load paused clients: ${paused.error.message}`);
      if (payments.error) throw new Error(`Could not load payments: ${payments.error.message}`);
      return { workspaceId: m.workspace_id, workspaceName: m.workspace_name, paused: paused.data, payments: payments.data };
    }),
  );
  const now = new Date();
  const programs = coach.programs;
  const twoStep = coach.two_step;

  return (
    <>
      <PageHeader title={nameOr(coach.name)} subtitle={workspaces.length ? `Coach · ${workspaces.join(', ')}` : 'Coach'} />
      <div className={styles.grid4}>
        <KpiTile
          label="CLIENTS"
          value={coach.clients.length}
          note={coach.clients.length ? coach.clients.map((c) => nameOr(c.name).split(' ')[0]).join(', ') : 'none yet'}
        />
        <KpiTile
          label="PROGRAMS"
          value={programs.length}
          note={programs.length ? programs.slice(0, 3).map((p) => `${p.name} · ${p.weeks} week${p.weeks === 1 ? '' : 's'}`).join(', ') : 'none yet'}
        />
        <KpiTile label="MEALS SHARED" value={coach.meals_shared} note={coach.meals_shared ? 'in their library' : 'none yet'} />
        <KpiTile label="REPLY TIME" value={replyTimeLabel(coach.median_reply_minutes_30d)} note="median, last 30 days" />
      </div>
      <Panel title="Two-step sign-in">
        <dl className={styles.facts}>
          <div>
            <dt>Passkeys</dt>
            <dd>{twoStep.passkeys.length ? `${twoStep.passkeys.length} · ${twoStep.passkeys.join(', ')}` : 'None'}</dd>
          </div>
          <div>
            <dt>Authenticator</dt>
            <dd>{twoStep.authenticator ? 'On' : 'Off'}</dd>
          </div>
          <div>
            <dt>Recovery codes</dt>
            <dd>{twoStep.set_up ? `${twoStep.recovery_codes_left} left` : 'Not set up'}</dd>
          </div>
          <div>
            <dt>Last sign-in</dt>
            <dd>
              {twoStep.last_signin_at ? (
                <>
                  <LocalTime iso={twoStep.last_signin_at} kind="when" />
                  {twoStep.last_signin_method ? ` · ${SIGNIN_METHOD_LABEL[twoStep.last_signin_method]}` : ''}
                </>
              ) : (
                'Not yet'
              )}
            </dd>
          </div>
        </dl>
        {roleAtLeast(admin.role, 'owner') && admin.userId !== id ? (
          <ResetTwoStep userId={id} coachName={nameOr(coach.name)} passkeys={twoStep.passkeys.length} authenticator={twoStep.authenticator} />
        ) : null}
      </Panel>
      {roleAtLeast(admin.role, 'owner') && billingCards.map((c) => (
        <BillingCard key={c.workspaceId} workspaceName={c.workspaceName} row={billing.get(c.workspaceId)} paused={c.paused} payments={c.payments} now={now} />
      ))}
      <Panel title="Clients">
        {coach.clients.length === 0 ? (
          <p className={styles.empty}>No clients yet. The coach invites them from their own app.</p>
        ) : (
          <ul className={styles.lines}>
            {coach.clients.map((c) => (
              <li key={c.user_id}><Link href={`/clients/${c.user_id}`} className={styles.rowLink}>{nameOr(c.name)}</Link></li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

'use client';

import { useEffect } from 'react';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { Conversation } from '@/app/(coach)/messages/conversation';
import messageStyles from '@/app/(coach)/messages/messages.module.css';
import { ClientCalendar } from '@/app/(coach)/clients/[clientId]/client-calendar';
import type { ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import pageStyles from '@/app/(coach)/clients/[clientId]/client-page.module.css';
import { DocumentsView } from '@/app/(coach)/clients/[clientId]/documents-tab/documents-view';
import { FoodView } from '@/app/(coach)/clients/[clientId]/food-tab/food-view';
import { NutritionView } from '@/app/(coach)/clients/[clientId]/nutrition-tab/nutrition-view';
import type { NutritionTabData } from '@/lib/nutrition';
import { InsightsView } from '@/app/(coach)/insights/insights-view';
import { isCategory } from '@/lib/insights';
import { FormsTabView } from '@/app/(coach)/clients/[clientId]/forms-tab/forms-tab-view';
import { LimitationsView } from '@/app/(coach)/clients/[clientId]/assessments/limitations-view';
import { MetricsView } from '@/app/(coach)/clients/[clientId]/metrics/metrics-view';
import { markClientMetricNotificationsRead } from '@/app/(coach)/notifications/actions';
import { OverviewView } from '@/app/(coach)/clients/[clientId]/overview/overview-view';
import settingsStyles from '@/app/(coach)/clients/[clientId]/settings-tab/settings.module.css';
import { WorkoutSwapCard } from '@/app/(coach)/clients/[clientId]/settings-tab/workout-swap-card';
import { StickersPanel } from '@/app/(coach)/clients/[clientId]/stickers-panel';
import { StrengthPanel } from '@/app/(coach)/clients/[clientId]/strength-panel';
import { RemoveClientButton } from '@/app/(coach)/clients/row-actions';
import calendarStyles from '@/components/calendar/calendar.module.css';
import { StrengthSection } from '@/components/strength/strength-section';
import { Card } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { ClientOverview } from '@/lib/client-overview';
import type { DocumentRow } from '@/app/(coach)/clients/[clientId]/documents-tab/documents-view';
import type { FoodData, FormsData, InsightsData, LimitationsData, MetricsData, ShellCoach } from './load-tabs';
import type { TrainingData, TrainingQuery } from './load-training';

// Each tab of the client page, drawn from what the browser read (load-tabs.ts, load-training.ts) exactly as its
// server page drew it.

type Client = ClientRef;
const readOnlyOf = (client: Client) => client.removedAt !== null;
const lastNameOf = (client: Client) => (client.name.startsWith(client.firstName) ? client.name.slice(client.firstName.length).trim() : '');

export function OverviewTab({ client, coach, data }: { client: Client; coach: ShellCoach; data: ClientOverview }) {
  return <OverviewView data={data} clientName={client.name} units={coach.units} coachId={coach.userId} readOnly={readOnlyOf(client)} />;
}

export function TrainingTab({ client, coach, data, query }: { client: Client; coach: ShellCoach; data: TrainingData; query: TrainingQuery }) {
  const { history } = data;
  return (
    <div className={calendarStyles.page}>
      {/* The calendar (assign a program, add a workout) comes first; stickers, bests and strength sit below. */}
      <ClientCalendar
        client={client}
        coachId={coach.userId}
        view={query.view}
        from={query.from}
        entries={data.entries}
        clientLogs={data.clientLogs}
        assignments={data.assignments}
        library={data.library}
        programs={data.programs}
        upcomingWorkouts={data.upcomingWorkouts}
        {...(data.hints ? { hints: data.hints } : {})}
        nearby={data.nearby}
        calendarOpen={query.calendarOpen}
        nearbyClientLogs={data.nearbyClientLogs}
        viewInAddress={query.viewInAddress}
        openOnLoad={query.openOnLoad}
        units={coach.unitPrefs}
        workspaceId={coach.workspaceId}
      />
      <StickersPanel data={data.stickers} units={coach.units} />
      <StrengthPanel data={data.strength} units={coach.units} />
      {history ? (
        // The client header's "Message history" link lands here.
        <section id="message-history" aria-labelledby="history-heading">
          <h2 id="history-heading" className={calendarStyles.historyHeading}>Messages</h2>
          <div className={cx(messageStyles.pane, messageStyles.embedded)}>
            <Conversation
              key={client.id}
              conversationId={history.conversationId}
              workspaceId={coach.workspaceId}
              me={coach.userId}
              clientId={client.id}
              clientName={client.name}
              rows={history.rows}
              theirReadAt={history.theirReadAt}
              readOnly
              embedded
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function MetricsTab({ client, coach, data, openScan }: { client: Client; coach: ShellCoach; data: MetricsData; openScan: boolean }) {
  // Opening a client's Metrics clears their "New value" (the notifications of what they logged), once per visit.
  useEffect(() => {
    markClientMetricNotificationsRead(client.id).catch(() => {
      // The server logs a failed mark; the next visit marks them again.
    });
  }, [client.id]);
  return (
    <MetricsView
      workspaceId={coach.workspaceId}
      client={{ id: client.id, name: client.name, firstName: client.firstName }}
      units={coach.units}
      entries={data.entries}
      layouts={data.layouts}
      required={data.required}
      progress={data.progress}
      photos={data.photos}
      readOnly={readOnlyOf(client)}
      openScan={openScan}
      strength={<StrengthSection clientId={client.id} rows={data.strengthRows} />}
    />
  );
}

export function LimitationsTab({ client, data, autoStart }: { client: Client; data: LimitationsData; autoStart: boolean }) {
  return (
    <LimitationsView
      client={{ id: client.id, name: client.name, firstName: client.firstName }}
      cycles={data.cycles}
      library={data.library}
      templates={data.templates}
      initialKeys={data.initialKeys}
      latest={data.latest}
      findings={data.findings}
      flags={data.flags}
      readOnly={readOnlyOf(client)}
      autoStart={autoStart}
    />
  );
}

export function FoodTab({ client, data, serverZone, pickedWeek }: { client: Client; data: FoodData; serverZone: string | null; pickedWeek: boolean }) {
  return (
    <FoodView
      key={data.monday}
      clientId={client.id}
      firstName={client.firstName}
      monday={data.monday}
      targets={data.week.targets}
      meals={data.week.meals}
      everLogged={data.week.everLogged}
      readOnly={readOnlyOf(client)}
      serverZone={serverZone}
      clientZone={data.clientZone}
      pickedWeek={pickedWeek}
    />
  );
}

export function DocumentsTab({ client, coach, documents }: { client: Client; coach: ShellCoach; documents: DocumentRow[] }) {
  return <DocumentsView workspaceId={coach.workspaceId} client={{ id: client.id, firstName: client.firstName }} documents={documents} readOnly={readOnlyOf(client)} />;
}

export function InsightsTab({ client, data, openId, category }: { client: Client; data: InsightsData; openId: string | null; category: string | null }) {
  return (
    <InsightsView
      rows={data.rows}
      drafts={data.drafts}
      basePath={`/clients/${client.id}/insights`}
      category={isCategory(category) ? category : 'all'}
      openId={openId}
      clientScoped
    />
  );
}

export function FormsTab({ client, data }: { client: Client; data: FormsData }) {
  return (
    <FormsTabView
      client={{ id: client.id, firstName: client.firstName, lastName: lastNameOf(client) }}
      forms={data.forms}
      templates={data.templates}
      detail={data.detail}
      checkin={data.checkin}
      readOnly={readOnlyOf(client)}
    />
  );
}

/**
 * Settings for one client: Training (whether they can swap workouts), then Remove client (their
 * history stays under Past clients). A past client's page shows only how they were removed.
 */
export function SettingsTab({ client, allowSwap }: { client: Client; allowSwap: boolean }) {
  return (
    <section className={settingsStyles.stack} aria-labelledby="settings-heading">
      <h2 id="settings-heading" tabIndex={-1} className={pageStyles.heading}>Settings</h2>
      {client.removedAt ? null : <WorkoutSwapCard clientId={client.id} firstName={client.firstName} initial={allowSwap} />}
      <Card className={pageStyles.card} aria-labelledby="remove-heading">
        <h3 id="remove-heading" className={settingsStyles.title}>Remove client</h3>
        {client.removedAt ? (
          <p className={pageStyles.body}>
            {client.firstName} was removed on <LocalDate iso={client.removedAt} />. Their history stays here, read-only. Invite them again
            from Clients to bring everything back.
          </p>
        ) : (
          <>
            <p className={pageStyles.body}>
              {client.firstName} loses access to your workouts, messages and community. Their history stays under Past clients, and
              inviting them again brings everything back.
            </p>
            <div className={pageStyles.actions}>
              <RemoveClientButton userId={client.id} name={client.name} focusAfterId="settings-heading" />
            </div>
          </>
        )}
      </Card>
    </section>
  );
}

export function NutritionTab({ client, data }: { client: Client; data: NutritionTabData }) {
  return <NutritionView clientId={client.id} firstName={client.firstName} data={data} readOnly={readOnlyOf(client)} />;
}

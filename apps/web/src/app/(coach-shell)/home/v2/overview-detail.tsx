'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { compareByLastName, formatShortDate, localDateOf, type IsoDate, type Units } from '@caltracker/shared';
import { AdaptiveDialog, ErrorText, ListRow, RowList } from '@/components/ui';
import type { ActivityPr } from '@/lib/home-v2/activity';
import {
  adherenceByClient,
  formsSentList,
  loadAdherenceParts,
  loadPeriodPrs,
  loadSentForms,
  prDetailValue,
  prsList,
  type ClientAdherence,
  type SentForm,
} from '@/lib/home-v2/overview-detail';
import type { createBrowserSupabase } from '@/lib/supabase/client';
import home from '../home.module.css';
import { Avatar } from './sections';
import styles from './v2.module.css';

export type OverviewTileKey = 'clients' | 'adherence' | 'forms' | 'prs';
type Client = { id: string; firstName: string; lastName: string };
type Loaded =
  | { kind: 'adherence'; rows: ClientAdherence[] }
  | { kind: 'forms'; rows: SentForm[] }
  | { kind: 'prs'; rows: ActivityPr[]; exerciseNames: Map<string, string> };

const TITLES: Record<OverviewTileKey, string> = { clients: 'Active clients', adherence: 'Workout adherence', forms: 'Forms returned', prs: 'New PRs' };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fullName = (c: Client | undefined) => (c ? `${c.firstName} ${c.lastName}`.trim() || 'Client' : 'Client');

/**
 * What a Client overview number is made of, for the chosen period (tap a tile on Home): the active clients, each
 * client's adherence with the workouts missed, the forms sent and which came back, the lifts improved and by whom.
 * Each row opens the client (or the workout, or their forms).
 */
export function OverviewDetail({
  tile,
  supabase,
  workspaceId,
  range,
  periodText,
  today,
  timeZone,
  units,
  clients,
  paused,
  onClose,
}: {
  tile: OverviewTileKey;
  supabase: ReturnType<typeof createBrowserSupabase>;
  workspaceId: string;
  range: { from: IsoDate; to: IsoDate };
  periodText: string;
  today: IsoDate;
  timeZone: string;
  units: Units;
  clients: readonly Client[];
  paused: ReadonlySet<string>;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const active = clients.filter((c) => !paused.has(c.id)).sort(compareByLastName);
  const activeKey = active.map((c) => c.id).join(',');

  useEffect(() => {
    if (tile === 'clients') return;
    let live = true;
    const ids = new Set(activeKey ? activeKey.split(',') : []);
    const load: Promise<Loaded> =
      tile === 'adherence'
        ? loadAdherenceParts(supabase, workspaceId, range, today).then((p) => ({ kind: 'adherence', rows: adherenceByClient(p.planned, p.swapDone, ids, range, today) }))
        : tile === 'forms'
          ? loadSentForms(supabase, workspaceId, range).then((rows) => ({ kind: 'forms', rows: formsSentList(rows, ids) }))
          : loadPeriodPrs(supabase, workspaceId, range).then((p) => ({ kind: 'prs', rows: prsList(p.prs, ids, range, timeZone), exerciseNames: p.exerciseNames }));
    load.then(
      (l) => {
        if (!live) return;
        setLoaded(l);
        setFailed(false);
      },
      (e: unknown) => {
        console.warn(`[home] could not load the ${tile} breakdown: ${String(e)}`);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
    // range is a new object every render; its days are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tile, supabase, workspaceId, range.from, range.to, today, timeZone, activeKey, tries]);

  const day = (at: string) => formatShortDate(localDateOf(at, timeZone), today);
  let subtitle: ReactNode = periodText;
  let body: ReactNode;

  if (tile === 'clients') {
    const pausedList = clients.filter((c) => paused.has(c.id)).sort(compareByLastName);
    subtitle = pausedList.length > 0 ? `${plural(active.length, 'active client', 'active clients')} · ${pausedList.length} paused, not counted` : plural(active.length, 'active client', 'active clients');
    body = (
      <>
        {active.length === 0 ? <p className={home.empty}>No active clients.</p> : <ClientRows clients={active} meta={() => undefined} />}
        {pausedList.length > 0 ? (
          <>
            <h3 className={styles.detailHeading}>Paused</h3>
            <ClientRows clients={pausedList} meta={() => 'Paused, not counted'} />
          </>
        ) : null}
      </>
    );
  } else if (failed) {
    body = (
      <div className={styles.problem}>
        <ErrorText code="home_overview_failed" />
        <button type="button" className={styles.editButton} onClick={() => {
            setFailed(false);
            setTries((n) => n + 1);
          }}>
          Try again
        </button>
      </div>
    );
  } else if (!loaded || loaded.kind !== tile) {
    body = <p className={home.empty} aria-busy="true">Loading…</p>;
  } else if (loaded.kind === 'adherence') {
    const due = loaded.rows.reduce((n, r) => n + r.due, 0);
    const done = loaded.rows.reduce((n, r) => n + r.done, 0);
    subtitle = `${done} of ${plural(due, 'due workout', 'due workouts')} done · ${periodText}`;
    body = (
      <RowList aria-label="Adherence by client" data-testid="overview-detail-list">
        {loaded.rows.map((r) => {
          const c = byId.get(r.clientId);
          const missed = r.missed.map((m) => `${m.name} (${formatShortDate(m.scheduledOn, today)})`).join(', ');
          return (
            <ListRow
              key={r.clientId}
              href={`/clients/${r.clientId}`}
              leading={<Avatar name={fullName(c)} />}
              title={fullName(c)}
              meta={r.due === 0 ? 'Nothing due' : `${r.done} of ${r.due} done${missed ? ` · Missed: ${missed}` : ''}`}
              end={<span className={styles.detailEnd}>{r.due === 0 ? '–' : `${Math.round((r.done / r.due) * 100)}%`}</span>}
            />
          );
        })}
      </RowList>
    );
  } else if (loaded.kind === 'forms') {
    const back = loaded.rows.filter((f) => f.status === 'submitted').length;
    subtitle = `${back} of ${plural(loaded.rows.length, 'form', 'forms')} returned · ${periodText}`;
    body =
      loaded.rows.length === 0 ? (
        <p className={home.empty}>No forms sent to clients in this period.</p>
      ) : (
        <RowList aria-label="Forms sent" data-testid="overview-detail-list">
          {loaded.rows.map((f) => {
            const c = byId.get(f.clientId);
            const returned = f.status === 'submitted';
            return (
              <ListRow
                key={f.id}
                href={`/clients/${f.clientId}/forms`}
                leading={<Avatar name={fullName(c)} />}
                title={f.name}
                meta={`${fullName(c)} · Sent ${day(f.createdAt)}${returned && f.submittedAt ? ` · Returned ${day(f.submittedAt)}` : ''}`}
                end={returned ? undefined : <span className={styles.detailWaiting}>Waiting</span>}
              />
            );
          })}
        </RowList>
      );
  } else {
    const names = loaded.exerciseNames;
    const people = new Set(loaded.rows.map((p) => p.clientId)).size;
    subtitle = `${plural(loaded.rows.length, 'lift', 'lifts')} improved by ${plural(people, 'client', 'clients')} · ${periodText}`;
    body =
      loaded.rows.length === 0 ? (
        <p className={home.empty}>No new PRs in this period.</p>
      ) : (
        <RowList aria-label="New PRs" data-testid="overview-detail-list">
          {loaded.rows.map((p) => {
            const c = byId.get(p.clientId);
            return (
              <ListRow
                key={`${p.clientId}|${p.logId}|${p.exerciseId}`}
                href={`/clients/${p.clientId}/logs/${p.logId}`}
                leading={<Avatar name={fullName(c)} />}
                title={names.get(p.exerciseId) ?? 'Exercise'}
                meta={`${fullName(c)} · ${day(p.achievedAt)}`}
                end={<span className={styles.detailEnd}>{prDetailValue(p, units)}</span>}
              />
            );
          })}
        </RowList>
      );
  }

  return (
    <AdaptiveDialog historyId={`overview-${tile}`} title={TITLES[tile]} titleSafe subtitle={subtitle} onClose={onClose} size="medium" noKeyboardOnTouch>
      <div className={styles.detailBody} data-testid={`overview-detail-${tile}`}>
        {body}
      </div>
    </AdaptiveDialog>
  );
}

function ClientRows({ clients, meta }: { clients: readonly Client[]; meta: (c: Client) => string | undefined }) {
  return (
    <RowList data-testid="overview-detail-list">
      {clients.map((c) => (
        <ListRow key={c.id} href={`/clients/${c.id}`} leading={<Avatar name={fullName(c)} />} title={fullName(c)} meta={meta(c)} />
      ))}
    </RowList>
  );
}

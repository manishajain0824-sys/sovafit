import { formatScanNumber, formatShortDate, localToday, rosterChange } from '@caltracker/shared';
import type { IsoDate, RosterRow, Units } from '@caltracker/shared';
import { ParentBackLink } from '@/components/back-link';
import { ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { requireCoach } from '@/lib/auth';
import { loadInbodyRoster } from '@/lib/inbody-roster';
import { getClient } from '@/lib/page-data';
import { createServerSupabase } from '@/lib/supabase/server';
import type { ClientRef } from '../[clientId]/client';
import { loadProgress, type ProgressData, type ScanRow } from '../[clientId]/progress/load';
import { ProgressSection } from '../[clientId]/progress/progress-section';
import { initials } from '../avatar';
import { InbodyList } from './inbody-list';
import styles from './inbody.module.css';

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * InBody scans, all clients (coach board #1, Dec 8): every client's latest scan with the change since the one before,
 * and the open client's scan history (the client page's own InBody scans section in its compact form, so Add, Edit
 * and Delete work the same). Desktop: the history beside the list. Below 1200 px: the history is its own page with
 * ‹ back to the list. The same screen under Clients and under Assessments; `basePath` is where it lives.
 */
export async function InbodyScreen({ basePath, searchParams }: { basePath: InbodyBasePath; searchParams: Promise<SearchParams> }) {
  const { workspaceId, units } = await requireCoach();
  const sp = await searchParams;
  const openId = typeof sp.client === 'string' ? sp.client : null;
  const supabase = await createServerSupabase();
  const today = localToday('UTC');
  // getClient only finds a current or past client of this workspace; anything else opens nothing.
  const [rows, client] = await Promise.all([loadInbodyRoster(supabase, workspaceId, today), openId ? getClient(openId) : Promise.resolve(null)]);
  const progress = client ? await loadProgress(supabase, workspaceId, client.id) : null;
  return (
    <InbodyView
      basePath={basePath}
      workspaceId={workspaceId}
      units={units}
      today={today}
      rows={rows}
      open={client && progress ? { client, progress } : null}
      openScan={sp.scan === '1'}
    />
  );
}

export type InbodyBasePath = '/clients/inbody' | '/assessments/inbody';

/** The screen from loaded data. `openScan`: "+ Add scan" on a row without scans opens the form straight away (?scan=1). */
export function InbodyView({
  basePath,
  workspaceId,
  units,
  today,
  rows,
  open,
  openScan = false,
}: {
  basePath: InbodyBasePath;
  workspaceId: string;
  units: Units;
  today: IsoDate;
  rows: RosterRow[];
  open: { client: ClientRef; progress: ProgressData } | null;
  openScan?: boolean;
}) {
  const client = open?.client ?? null;
  const progress = open?.progress ?? null;
  return (
    <div className={styles.split} data-open={client ? '' : undefined}>
      <div className={styles.listPane}>
        <InbodyList rows={rows} units={units} today={today} basePath={basePath} openId={client?.id ?? null} />
      </div>
      <div className={styles.panelPane}>
        {client && progress ? (
          <>
            <ParentBackLink href={basePath} label="InBody scans" className={styles.backOnly} />
            <ScanPanel workspaceId={workspaceId} client={client} units={units} progress={progress} today={today} openScan={openScan} />
          </>
        ) : (
          <div className={cx(styles.card, styles.placeholder)}>Pick a client to see their scan history.</div>
        )}
      </div>
    </div>
  );
}

/** A small trend line of one measure over the client's scans (oldest left), drawn only with two or more values. */
function Sparkline({ scans, metric }: { scans: ScanRow[]; metric: string }) {
  const vals = scans.flatMap((s) => (s.values[metric] === undefined ? [] : [s.values[metric]])).reverse();
  if (vals.length < 2) return null;
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const points = vals.map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(1)},${(22 - ((v - min) / (max - min || 1)) * 20).toFixed(1)}`).join(' ');
  return (
    <svg className={styles.spark} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function ScanPanel({ workspaceId, client, units, progress, today, openScan }: { workspaceId: string; client: ClientRef; units: Units; progress: ProgressData; today: IsoDate; openScan: boolean }) {
  // Coach-entered scans, newest first (a client's own weigh-ins show in the history but aren't counted as scans here).
  const scans = progress.scans.filter((s) => s.source === 'coach');
  const latest = scans[0];
  const first = scans.at(-1);
  const value = (key: string, unit = false) => (latest?.values[key] === undefined ? '–' : formatScanNumber(key, latest.values[key], units, { unit }));

  const head = (
    <>
      <span aria-hidden="true" className={cx(styles.avatar, styles.avatarBig)}>{initials(client.name)}</span>
      <div className={styles.panelName}>
        <h2>{client.name}</h2>
        <span>
          {scans.length === 0 || !first
            ? 'No scans yet'
            : `${scans.length} ${scans.length === 1 ? 'scan' : 'scans'} · since ${formatShortDate(first.measuredOn, today)}`}
        </span>
      </div>
      <ButtonLink href={`/clients/${client.id}`} variant="secondary" size="compact">Profile</ButtonLink>
    </>
  );

  const top = latest ? (
    <>
      <dl className={styles.tiles}>
        {(
          [
            { key: 'body_fat_pct', label: 'Body fat', wide: 'Body fat' },
            { key: 'smm_kg', label: 'Muscle', wide: 'Muscle (SMM)' },
            { key: 'weight_kg', label: 'Weight', wide: 'Weight' },
          ] as const
        ).map(({ key, label, wide }) => {
          const v = latest.values[key];
          const start = scans.slice(1).reverse().find((s) => s.values[key] !== undefined)?.values[key];
          const change = v !== undefined && start !== undefined ? rosterChange(key, v, start, units) : null;
          return (
            <div key={key} className={styles.tile}>
              <dt>
                <span className={styles.narrowOnly}>{label}</span>
                <span className={styles.wideOnly}>{wide}</span>
              </dt>
              <dd className={styles.tileValue}>
                {value(key, true)}
                {change ? <span className={cx(styles.delta, styles[change.tone])}>{change.text}</span> : null}
              </dd>
              <dd className={styles.tileSpark}>
                <Sparkline scans={scans} metric={key} />
              </dd>
            </div>
          );
        })}
      </dl>
      {/* Phone: the rest of the latest scan, which the wide history table shows as columns. */}
      <dl className={cx(styles.tiles, styles.narrowOnly)}>
        <div className={styles.tile}>
          <dt>Lean mass</dt>
          <dd className={styles.tileValue}>{value('lbm_kg', true)}</dd>
        </div>
        <div className={styles.tile}>
          <dt>BMI · BMR</dt>
          <dd className={styles.tileValue}>{`${value('bmi')} · ${value('bmr_kcal')}`}</dd>
        </div>
        <div className={styles.tile}>
          <dt>Visceral</dt>
          <dd className={styles.tileValue}>{value('visceral_fat')}</dd>
        </div>
      </dl>
      {scans.length > 1 && first ? (
        <p className={styles.note}>Changes above are since the first scan ({formatShortDate(first.measuredOn, today)}). Rows show the change since the scan before.</p>
      ) : null}
    </>
  ) : null;

  return (
    <div className={cx(styles.card, styles.panel)} data-scan-panel={client.id}>
      <ProgressSection
        workspaceId={workspaceId}
        client={{ id: client.id, name: client.name, firstName: client.firstName }}
        units={units}
        data={progress}
        readOnly={client.removedAt !== null}
        openScan={openScan}
        compact={{ head, top }}
      />
    </div>
  );
}

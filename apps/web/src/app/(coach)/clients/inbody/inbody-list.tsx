'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { INBODY_STALE_DAYS, ROSTER_SORTS, ROSTER_SORT_LABELS, formatScanNumber, formatShortDate, rosterChange, rosterView } from '@caltracker/shared';
import type { IsoDate, RosterMetric, RosterRow, RosterSort, Units } from '@caltracker/shared';
import { ButtonLink, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useUrlChoice } from '@/lib/url-state';
import { initials } from '../avatar';
import clients from '../clients.module.css';
import styles from './inbody.module.css';

const STALE_CHOICES = ['all', 'stale'] as const;
/** The list and the open client's history side by side (inbody.module.css .split). */
const SIDE_BY_SIDE = '(min-width: 1200px)';

/** The value as shown ("182.4 lb", "18.9%", "6"), or a dash when the latest scan didn't have it. */
export function RosterValue({ row, metric, units }: { row: RosterRow; metric: RosterMetric; units: Units }) {
  const v = row.latest[metric];
  if (v === undefined) return <span className={styles.muted}>–</span>;
  const prev = row.previous[metric];
  const change = prev === undefined ? null : rosterChange(metric, v, prev, units);
  return (
    <>
      <span className={styles.value}>{formatScanNumber(metric, v, units, { unit: true })}</span>
      {change ? <span className={cx(styles.delta, styles[change.tone])}>{change.text}</span> : null}
    </>
  );
}

/**
 * The list of every client's latest scan: search by name, "No scan in 60+ days", sort (all three kept in the address,
 * so Back and the history page's ‹ come back to the same list). A table when the list is wide, rows when narrow. Each
 * client opens their scan history (?client=). Side by side, the history always shows a client in the list: the first
 * one when none is open, or when a search or the filter hides the open one (none when the list is empty).
 */
export function InbodyList({ rows, units, today, basePath, openId }: { rows: RosterRow[]; units: Units; today: IsoDate; basePath: string; openId: string | null }) {
  const { query, debounced, setQuery } = useSearchQuery({ urlParam: 'q' });
  const [staleChoice, setStale] = useUrlChoice('due', STALE_CHOICES, 'all');
  const [sort, setSort] = useUrlChoice<RosterSort>('sort', ROSTER_SORTS, 'latest');
  const params = useSearchParams();
  const router = useRouter();
  const staleOnly = staleChoice === 'stale';
  const shown = rosterView(rows, { query: debounced, staleOnly, sort });
  const staleCount = rows.filter((r) => r.stale).length;

  const hrefOf = (id: string | null, addScan = false) => {
    const p = new URLSearchParams(params.toString());
    if (id) p.set('client', id);
    else p.delete('client');
    if (addScan) p.set('scan', '1');
    const q = p.toString();
    return q ? `${basePath}?${q}` : basePath;
  };

  const firstId = shown[0]?.clientId ?? null;
  const openShown = openId !== null && shown.some((r) => r.clientId === openId);
  useEffect(() => {
    if (openShown || openId === firstId || !window.matchMedia(SIDE_BY_SIDE).matches) return;
    router.replace(hrefOf(firstId), { scroll: false });
    // hrefOf reads the current address; running again only when what's shown changes is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openShown, openId, firstId]);

  const dateOf = (r: RosterRow) =>
    r.latestOn === null ? <span className={styles.muted}>No scans yet</span> : <span className={r.stale ? styles.stale : undefined}>{formatShortDate(r.latestOn, today)}</span>;
  const addScan = (r: RosterRow) => (
    <ButtonLink href={hrefOf(r.clientId, true)} variant="secondary" size="compact" className={styles.rowAdd} aria-label={`Add a scan for ${r.name}`}>
      + Add scan
    </ButtonLink>
  );

  return (
    <>
      <div className={styles.toolbar} role="search" aria-label="Find clients">
        <SearchBox label="Search clients" value={query} onChange={setQuery} />
        <div className={styles.controls}>
          <button type="button" aria-pressed={staleOnly} className={clients.filterChip} onClick={() => setStale(staleOnly ? 'all' : 'stale')}>
            No scan in {INBODY_STALE_DAYS}+ days · <span className={clients.filterCount}>{staleCount}</span>
          </button>
          <label className={clients.sortField}>
            <span>Sort:</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as RosterSort)} className={clients.sortSelect}>
              {ROSTER_SORTS.map((s) => (
                <option key={s} value={s}>{ROSTER_SORT_LABELS[s]}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <p role="status" className={clients.visuallyHidden}>{`Showing ${shown.length} of ${rows.length} clients`}</p>

      {rows.length === 0 ? (
        <p className={styles.note}>No clients yet. Invite one from All clients.</p>
      ) : shown.length === 0 ? (
        debounced.trim() ? (
          <SearchEmpty things="clients" query={debounced} onClear={() => setQuery('')} />
        ) : (
          <p className={styles.note}>Every client has had a scan in the last {INBODY_STALE_DAYS} days.</p>
        )
      ) : (
        <div className={cx(styles.card, styles.listCard)}>
          <table className={styles.table}>
            <caption className={clients.visuallyHidden}>Every client&apos;s latest InBody scan</caption>
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Latest scan</th>
                <th scope="col">Weight</th>
                <th scope="col">Body fat</th>
                <th scope="col">Muscle (SMM)</th>
                <th scope="col">Visceral</th>
                <th scope="col">Scans</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.clientId} aria-current={r.clientId === openId ? 'true' : undefined} data-client-row={r.clientId}>
                  <td>
                    <Link href={hrefOf(r.clientId)} className={cx(styles.who, styles.rowLink)} scroll={false}>
                      <span aria-hidden="true" className={styles.avatar}>{initials(r.name)}</span>
                      {r.name}
                    </Link>
                  </td>
                  {r.latestOn === null ? (
                    <>
                      <td colSpan={4}>{dateOf(r)}</td>
                      <td colSpan={2} className={styles.addCell}>{addScan(r)}</td>
                    </>
                  ) : (
                    <>
                      <td>{dateOf(r)}</td>
                      <td><RosterValue row={r} metric="weight_kg" units={units} /></td>
                      <td><RosterValue row={r} metric="body_fat_pct" units={units} /></td>
                      <td><RosterValue row={r} metric="smm_kg" units={units} /></td>
                      <td><RosterValue row={r} metric="visceral_fat" units={units} /></td>
                      <td className={styles.muted}>{r.scanCount}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className={styles.rows} aria-label="Clients' latest InBody scans">
            {shown.map((r) => (
              <li key={r.clientId} className={styles.row}>
                <Link href={hrefOf(r.clientId)} className={styles.rowInner} aria-current={r.clientId === openId ? 'true' : undefined}>
                  <span aria-hidden="true" className={styles.avatar}>{initials(r.name)}</span>
                  <span className={styles.rowName}>
                    <b>{r.name}</b>
                    <small>
                      {dateOf(r)}
                      {r.latest.weight_kg !== undefined ? ` · ${formatScanNumber('weight_kg', r.latest.weight_kg, units, { unit: true })}` : ''}
                    </small>
                  </span>
                  {r.latestOn !== null ? (
                    <span className={styles.rowVals}>
                      BF <RosterValue row={r} metric="body_fat_pct" units={units} />
                      <br />
                      SMM <RosterValue row={r} metric="smm_kg" units={units} />
                    </span>
                  ) : null}
                  {r.latestOn !== null ? <span aria-hidden="true" className={styles.chevron}>›</span> : null}
                </Link>
                {r.latestOn === null ? addScan(r) : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className={styles.note}>Change is since each client&apos;s previous scan.</p>
    </>
  );
}

'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { ErrorText } from '@/components/ui';
import { PHOTO_ANGLES, defaultPair, idsForPair, type CheckIn, type PhotoAngle } from './check-ins';
import { progressPhotoLinks } from './actions';
import type { ProgressPhotosData } from './load';
import styles from './progress-photos.module.css';

const ANGLE_LABEL: Record<PhotoAngle, string> = { front: 'Front', side: 'Side', back: 'Back' };

/** "1 Nov 2026" from a plain day (no time zone: the day is the client's own). */
export function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

type Links = { key: string; urls: Record<string, string> } | { key: string; error: ErrorCode };

/**
 * Progress photos on the client's Metrics tab, read-only: pick two check-in days and see them side by side, front,
 * side and back. Shown only when the client turned photos on. Links are made on the server for the two picked days
 * and last two minutes (a photo that fails to load asks for fresh links once). Nothing here edits or deletes a photo.
 */
export function ProgressPhotosSection({ clientId, clientFirstName, data }: { clientId: string; clientFirstName: string; data: ProgressPhotosData }) {
  if (!data.consented) return null;
  return <Section clientId={clientId} clientFirstName={clientFirstName} checkIns={data.checkIns} />;
}

function Section({ clientId, clientFirstName, checkIns }: { clientId: string; clientFirstName: string; checkIns: CheckIn[] }) {
  const start = defaultPair(checkIns);
  const [before, setBefore] = useState(start?.before ?? '');
  const [after, setAfter] = useState(start?.after ?? '');
  const [links, setLinks] = useState<Links | null>(null);
  const [retry, setRetry] = useState(0);
  const retried = useRef<string | null>(null);
  const headingId = useId();
  const key = `${before}|${after}|${retry}`;

  useEffect(() => {
    if (checkIns.length === 0) return;
    let stale = false;
    progressPhotoLinks(clientId, idsForPair(checkIns, before, after))
      .then((r) => {
        if (stale) return;
        setLinks(r.ok ? { key, urls: r.urls } : { key, error: r.code });
      })
      .catch(() => {
        if (!stale) setLinks({ key, error: 'progress_photo_open_failed' });
      });
    return () => {
      stale = true;
    };
  }, [clientId, checkIns, before, after, key]);

  const urls = links && links.key === key && 'urls' in links ? links.urls : null;
  const error = links && links.key === key && 'error' in links ? links.error : null;
  const pairKey = `${before}|${after}`;
  const expired = () => {
    // A link ran out while the page stayed open: ask once for fresh ones.
    if (retried.current === `${pairKey}|${retry}`) return;
    retried.current = `${pairKey}|${retry}`;
    setRetry((n) => n + 1);
  };
  const dayOf = (date: string) => checkIns.find((c) => c.date === date);

  return (
    <section className={styles.section} aria-labelledby={headingId} data-testid="progress-photos">
      <div className={styles.head}>
        <h2 id={headingId} className={styles.heading}>
          Progress photos
        </h2>
        <p className={styles.note}>{clientFirstName} shares these with you. You can look but not change them.</p>
      </div>
      {checkIns.length === 0 ? (
        <p className={styles.empty} data-testid="progress-photos-empty">
          {clientFirstName} has turned progress photos on but has not added any yet.
        </p>
      ) : (
        <>
          <div className={styles.pickers}>
            <DatePick label="Before" value={before} onChange={setBefore} checkIns={checkIns} />
            <DatePick label="Now" value={after} onChange={setAfter} checkIns={checkIns} />
          </div>
          {error ? (
            <ErrorText code={error} />
          ) : null}
          <div className={styles.compare} aria-busy={urls === null && !error}>
            {PHOTO_ANGLES.map((angle) => (
              <div key={angle} className={styles.angle} data-testid={`photos-${angle}`}>
                <h3 className={styles.angleName}>{ANGLE_LABEL[angle]}</h3>
                <div className={styles.pair}>
                  {[before, after].map((date, i) => (
                    <Shot key={i} label={`${ANGLE_LABEL[angle]}, ${dayLabel(date)}`} id={dayOf(date)?.photos[angle]} url={urls} onExpired={expired} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function DatePick({ label, value, onChange, checkIns }: { label: string; value: string; onChange: (v: string) => void; checkIns: CheckIn[] }) {
  const id = useId();
  return (
    <div className={styles.pick}>
      <label htmlFor={id} className={styles.pickLabel}>
        {label}
      </label>
      <select id={id} className={styles.select} value={value} onChange={(e) => onChange(e.target.value)}>
        {checkIns.map((c) => (
          <option key={c.date} value={c.date}>
            {dayLabel(c.date)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Shot({ label, id, url, onExpired }: { label: string; id: string | undefined; url: Record<string, string> | null; onExpired: () => void }) {
  if (!id) return <div className={styles.shot} data-state="none"><span className={styles.shotNote}>No photo</span></div>;
  const src = url?.[id];
  return (
    <div className={styles.shot} data-state={src ? 'ready' : 'loading'}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived private link; the image optimiser would cache and re-serve it
        <img loading="lazy" src={src} alt={label} className={styles.img} referrerPolicy="no-referrer" decoding="async" onError={onExpired} />
      ) : (
        <span className={styles.shotNote}>Loading…</span>
      )}
    </div>
  );
}

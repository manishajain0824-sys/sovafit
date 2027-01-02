'use client';

import { useEffect, useState } from 'react';
import { addDays, draftMonthName, draftWeek, type IsoDate } from '@caltracker/shared';
import { daysLine, dayShort, namesAnother, unsent, type PasteSet } from '@/lib/sova/paste';
import { firstName } from '@/lib/sova/skill-base';
import type { WorkoutReads } from '@/lib/sova/workout';
import { ChipButton, ChipRow } from './chat-bits';
import { WarnIcon } from './icons';
import { stopWords, WorkoutSteps } from './paste-draft-card';
import { DayGrid, LAST_WEEK } from './workout-draft-card';
import base from './sova.module.css';
import styles from './workout.module.css';

// A day for each workout of the pasted notes (drawing paste-notes-v2, screen 10): one week on screen, one workout at a time.

const weekOf = (today: IsoDate, date: IsoDate | null | undefined) => {
  for (let w = 0; date && w <= LAST_WEEK; w++) if (draftWeek(today, w).some((d) => d.date === date)) return w;
  return null;
};

export function PasteDaysCard({ set, today, planned, onSet, onBack, onNext }: { set: PasteSet; today: IsoDate; planned: WorkoutReads['planned']; onSet: (set: PasteSet) => void; onBack: () => void; onNext: () => void }) {
  const drafts = unsent(set);
  const at = Math.min(set.at, drafts.length - 1);
  const draft = drafts[at]!;
  const [week, setWeek] = useState(() => weekOf(today, draft.date) ?? 0);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState('');
  const days = draftWeek(today, week);
  const from = days[0]!.date;
  const clientId = set.client.id;
  useEffect(() => {
    let on = true;
    planned(clientId, from, addDays(from, 6))
      .then((all) => on && setBusy((old) => new Set([...old, ...all.map((w) => w.date)])))
      .catch(() => {}); // no dots: the Confirm card looks again
    return () => {
      on = false;
    };
  }, [clientId, from, planned]);

  const many = drafts.length > 1;
  const give = (date: IsoDate | null) => onSet({ ...set, at, drafts: set.drafts.map((d) => (d.key === draft.key ? { ...d, date } : d)) });
  const turn = (by: number) => {
    setWeek((w) => Math.min(LAST_WEEK, Math.max(0, w + by)));
    setSaid('');
  };
  const stop = namesAnother(set) ? stopWords(set) : null;
  const all = drafts.every((d) => d.date !== undefined);
  return (
    <>
      <p className={base.lab}>
        {many ? 'Pick days' : 'Pick a day'} · {draftMonthName(days[3]!.date)}
      </p>
      {many ? (
        <WorkoutSteps
          set={set}
          drafts={drafts}
          sub={dayShort}
          onAt={(i) => {
            setSaid('');
            setWeek((w) => weekOf(today, drafts[i]!.date) ?? w);
            onSet({ ...set, at: i });
          }}
        />
      ) : null}
      <DayGrid
        days={days}
        has={busy}
        picked={draft.date ?? null}
        why={(d) => (d.past ? 'This day has passed' : '')}
        onTap={(d, why) => {
          setSaid(why);
          if (!why) give(d.date);
        }}
      />
      <p className={base.fine} role="status">
        {said || `Dots are days ${firstName(set.client.name)} already has a workout.`}
      </p>
      <ChipRow>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={week === 0} onClick={() => turn(-1)}>
          ‹ Earlier
        </button>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={week === LAST_WEEK} onClick={() => turn(1)}>
          Later ›
        </button>
        <ChipButton label="Any day" on={draft.date === null} onClick={() => give(null)} />
      </ChipRow>
      {stop ? (
        <p className={base.warn}>
          <WarnIcon />
          <span>{stop}</span>
        </p>
      ) : null}
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!all || stop !== null} onClick={onNext}>
          Next
        </button>
      </div>
      {many ? (
        <p className={base.fine}>
          {daysLine({ ...set, drafts })}.{all ? '' : ' Next works once each has a day or Any day.'}
        </p>
      ) : null}
    </>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SLOT_LABELS, type ClientFlag } from '@caltracker/shared';
import { FlagsCard } from '@/components/flags/flags-card';
import { Button, PhoneActionBar } from '@/components/ui';
import { useLocalToday } from '@/lib/local-today';
import type { RunPaths } from './links';
import type { AssessmentDetail } from './load';
import { CheckIcon, NewPersonChip } from './parts';
import styles from './assessments.module.css';

/**
 * "Limitations & injuries" as a step of every run (AS4), after the last test and before the summary: the same body
 * map and flags (Pain / Limitation / Injury) as the client page. For a client it fills their own Limitations &
 * injuries (the same rows, nothing typed twice); for someone not in the app yet the flags stay with this assessment
 * and move to their page when it is added to a client. Flags save as they are added, so Back and Next only move.
 * On a desktop the steps are listed beside it.
 */
export function LimitationsStep({
  who,
  paths,
  assessment,
  flags,
}: {
  /** The client, or the person's name (id null) for someone not in the app yet. */
  who: { id: string | null; name: string };
  paths: RunPaths;
  assessment: AssessmentDetail;
  flags: ClientFlag[];
}) {
  const router = useRouter();
  const today = useLocalToday();
  const [moving, setMoving] = useState(false);
  const tests = assessment.tests;
  const total = tests.length + 3;
  const stepNo = tests.length + 2;
  const run = `${paths.base}/${assessment.id}`;

  return (
    <div className={styles.run} data-testid="assessment-limitations-step">
      <header className={styles.runHead}>
        <div>
          <p className={styles.caption}>
            <span data-ph-safe="">{who.name}</span> · {SLOT_LABELS[assessment.slot]} · step {stepNo} of {total}
            {paths.person ? <NewPersonChip /> : null}
          </p>
          <h1 className={styles.runTitle}>Limitations &amp; injuries</h1>
        </div>
        <button type="button" className={styles.close} aria-label="Close (your draft is kept)" onClick={() => router.push(paths.home)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <ol className={styles.progress} aria-label={`Step ${stepNo} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <li key={i} data-state={i + 1 < stepNo ? 'done' : i + 1 === stepNo ? 'current' : 'todo'} />
        ))}
      </ol>
      <div className={styles.stepLayout}>
        <nav className={styles.stepList} aria-label="Steps">
          <p className={styles.kicker}>
            {SLOT_LABELS[assessment.slot]} · {tests.length} {tests.length === 1 ? 'test' : 'tests'}
          </p>
          <ol>
            <li data-state="done">
              <span className={styles.stepMark} data-done="">
                <CheckIcon />
              </span>
              Before the tests
            </li>
            {tests.map((t, i) => (
              <li key={t.id} data-state={t.entry.status === 'pending' ? 'todo' : 'done'}>
                {t.entry.status === 'pending' ? (
                  <span className={styles.stepMark}>{i + 2}</span>
                ) : (
                  <span className={styles.stepMark} data-done="">
                    <CheckIcon />
                  </span>
                )}
                <span data-ph-safe="">{t.definition.name}</span>
              </li>
            ))}
            <li data-state="current" aria-current="step">
              <span className={styles.stepMark} data-current="">{stepNo}</span>
              Limitations &amp; injuries
            </li>
            <li data-state="todo">
              <span className={styles.stepMark}>{total}</span>
              Summary
            </li>
          </ol>
        </nav>
        <FlagsCard
          clientId={who.id}
          assessmentId={who.id === null ? assessment.id : undefined}
          clientName={who.name}
          flags={flags}
          readOnly={false}
          today={today}
        />
      </div>
      <PhoneActionBar label="Step actions">
        <Button variant="secondary" onClick={() => router.push(`${run}?test=${Math.max(1, tests.length)}`)} disabled={moving} phSafe>
          Back
        </Button>
        <Button
          onClick={() => {
            setMoving(true);
            router.push(`${run}/findings`);
          }}
          pending={moving}
          phSafe
          data-testid="next-summary"
        >
          Next: Summary
        </Button>
      </PhoneActionBar>
    </div>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { localToday, nextUp, programPosition, programStatCards, programTakeaways, type DeltaTone } from '@caltracker/shared';
import { ParentBackLink } from '@/components/back-link';
import { Glyph, type GlyphName } from '@/components/program-progression/glyph';
import { timelineColumns, timelineStyle } from './timeline-layout';
import { ProgressRing } from '@/components/program-progression/ring';
import { Card } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { requireCoach } from '@/lib/auth';
import { getClient } from '@/lib/page-data';
import { pageTitle } from '@/lib/page-titles';
import { loadProgramProgression } from '@/lib/program-progression';
import { createServerSupabase } from '@/lib/supabase/server';
import { ProgressionChart } from './chart';
import styles from './progression.module.css';

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  const { clientId } = await params;
  const client = await getClient(clientId);
  return client ? pageTitle('Program progression', client.name, 'Clients') : pageTitle('Not found');
}

const STAT_GLYPH: Record<string, GlyphName> = { 'Total Volume': 'dumbbell', 'Total Sets': 'layers', 'Avg. Intensity (RPE)': 'bars' };

const TONE_CLASS: Record<DeltaTone, string> = { up: styles.deltaUp!, down: styles.deltaDown!, same: styles.deltaSame! };

/**
 * A client's program progression: where they are in the running program, how each week compares with week 1 (volume,
 * sets, intensity once RPE is logged), each lift's weight and reps by week, and what is next. All from the program
 * assignment and the sets already logged.
 */
export default async function ProgramProgressionPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { workspaceId, units } = await requireCoach();
  const { clientId } = await params;
  const client = await getClient(clientId);
  if (!client) notFound();
  const supabase = await createServerSupabase();
  const data = await loadProgramProgression(supabase, workspaceId, client.id, (tz) => localToday(tz));
  const back = <ParentBackLink href={`/clients/${client.id}`} label={client.firstName || client.name} />;
  if (!data) {
    return (
      <div className={styles.page}>
        {back}
        <h1 className={styles.title}>Program progression</h1>
        <p className={styles.empty}>No program is running for {client.firstName || client.name} right now.</p>
      </div>
    );
  }
  const { run, weeks: pw, timeZone } = data;
  const pos = programPosition(run, localToday(timeZone));
  const cards = programStatCards(pw.totals, pos.week, units);
  const takeaways = programTakeaways(pw, pos.week, units);
  const next = nextUp(pos.week, pos.weeks);
  const nextWeek = Math.min(pos.week + 1, pos.weeks);

  return (
    <div className={styles.page}>
      {back}
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{run.programName}</h1>
          <p className={styles.sub}>{pos.weeks}-week program</p>
        </div>
        <span className={styles.pill} data-testid="progression-week-pill">Week {pos.week} of {pos.weeks}</span>
      </header>

      <Card className={styles.overview}>
        <ProgressRing size={220} percent={pos.percent} label={`${pos.weeksDone} of ${pos.weeks} weeks, ${pos.percent}% complete`}>
          <span className={styles.ringPercent}>{pos.percent}%</span>
          <span className={styles.ringWord}>Complete</span>
          <span className={styles.ringSmall}>{pos.weeksDone} of {pos.weeks} weeks</span>
        </ProgressRing>
        <div className={styles.timeline}>
          <h2 className={`${styles.cardTitle} ${styles.timelineTitle}`}>Program Timeline</h2>
          <ol className={styles.weeks} style={timelineStyle(pos.weeks)}>
            {Array.from({ length: pos.weeks }, (_, i) => i + 1).map((w) => {
              const state = w <= pos.weeksDone ? 'done' : w === nextWeek ? 'next' : 'later';
              const { phone, wide } = timelineColumns(pos.weeks);
              return (
                <li key={w} className={styles.weekItem} data-state={state} data-start-phone={(w - 1) % phone === 0 ? '' : undefined} data-start-wide={(w - 1) % wide === 0 ? '' : undefined}>
                  <span className={styles.weekDot} aria-hidden="true">{state === 'done' ? <Check /> : w}</span>
                  <span className={styles.weekLabel}>W{w}</span>
                  <span className={styles.srOnly}>Week {w}, {state === 'done' ? 'counted' : state === 'next' ? 'next' : 'to come'}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </Card>

      <ul className={styles.stats}>
        {cards.map((c) => (
          <li key={c.label} className={styles.stat} data-testid="progression-stat">
            <p className={styles.statLabel}><Glyph name={STAT_GLYPH[c.label] ?? 'bars'} />{c.label}</p>
            <p className={styles.statRow}>
              <span className={styles.statValue}>{c.value}</span>
              {c.delta ? <span className={`${styles.delta} ${TONE_CLASS[c.delta.tone]}`}>{c.delta.text}</span> : null}
            </p>
            {c.versus ? <p className={styles.statVs}>{c.versus}</p> : null}
          </li>
        ))}
      </ul>

      <Card className={styles.chartCard}>
        <ProgressionChart exercises={pw.exercises} weeks={pos.weeks} currentWeek={pos.week} units={units} />
      </Card>

      <div className={styles.pair}>
        <Card className={styles.takeaways}>
          <h2 className={styles.cardTitle}><Glyph name="target" />Key Takeaways</h2>
          <ul className={styles.takeList}>
            {takeaways.map((t) => (
              <li key={t.text} className={t.muted ? styles.takeMuted : undefined}>
                <span className={styles.bullet} aria-hidden="true">{t.muted ? '–' : <Check />}</span>
                {t.text}
              </li>
            ))}
          </ul>
        </Card>
        <Card className={styles.next}>
          <div className={styles.nextHead}>
            <h2 className={styles.cardTitle}><Glyph name="calendar" />Next Up</h2>
            <ChevronIcon direction="right" />
          </div>
          <p className={styles.nextTitle}>{next.title}</p>
          <p className={styles.nextBody}>{next.body}</p>
        </Card>
      </div>
    </div>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

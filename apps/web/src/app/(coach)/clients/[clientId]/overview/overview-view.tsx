'use client';

import { taskTodayFor, taskZoneFor, type Units } from '@caltracker/shared';
import { useLocalToday } from '@/lib/local-today';
import type { ClientOverview } from '@/lib/client-overview';
import { BodyMetricsCard, HighlightsCard, ProfileCard, TrainingCard, UpdatesCard } from './cards';
import { GoalCard, NotesCard } from './editors';
import { CardIcon } from '@/components/ui/card-icon';
import { FlagsCard } from '@/components/flags/flags-card';
import { TasksCard } from '@/components/tasks/tasks-card';
import { ProgramProgressionCard } from '@/components/program-progression/program-card';
import { TodayCard } from './today-card';
import { useNowMinute } from './use-now';
import { InjuryChip } from '../injury-chip';
import styles from '../client-page.module.css';

/**
 * The client Overview: the injury chip and the Today card on top, then Training & Highlights, Tasks, Body metrics & Updates, and the coach's side panel (Profile, Goal,
 * Limitations & injuries, Notes). Three columns from 1024 px (iPad landscape, laptop), two from 700 px, one below,
 * where Limitations & injuries moves up under Today so it is seen first (board AS9).
 */
export function OverviewView({ data, clientName, units, coachId, readOnly }: { data: ClientOverview; clientName: string; units: Units; coachId: string; readOnly: boolean }) {
  const today = useLocalToday();
  // Tasks count days in the client's time zone (their own, else the coach's), so overdue and "Mark done" match the
  // client's phone. Until the browser's clock is read (server render, hydration) the coach's day stands in.
  const now = useNowMinute();
  const viewerZone = now ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const taskToday = now ? taskTodayFor(now, data.profile.timeZone, viewerZone) : today;
  const taskZone = now ? taskZoneFor(data.profile.timeZone, viewerZone) : undefined;
  return (
    <>
    <InjuryChip flags={data.flags} />
    {readOnly ? null : <TodayCard data={data} today={today} coachId={coachId} clientName={clientName} />}
    <div className={styles.grid}>
      <div className={styles.column}>
        <TrainingCard data={data} today={today} />
        <HighlightsCard data={data} units={units} />
      </div>
      <div className={styles.column}>
        {/* Board TK1: right under Today on a phone, the middle column on a laptop. */}
        <TasksCard clientId={data.clientId} clientName={clientName} tasks={data.tasks} readOnly={readOnly} today={taskToday} timeZone={taskZone} className={styles.tasksFirst} />
        <BodyMetricsCard data={data} units={units} today={today} readOnly={readOnly} />
        <UpdatesCard data={data} units={units} />
      </div>
      <aside className={`${styles.column} ${styles.side}`} aria-label="About this client">
        <ProfileCard data={data} />
        <ProgramProgressionCard clientId={data.clientId} runs={data.programRuns} today={today} />
        <GoalCard clientId={data.clientId} firstName={data.firstName} goal={data.goal} today={today} readOnly={readOnly} />
        <FlagsCard clientId={data.clientId} clientName={clientName} flags={data.flags} readOnly={readOnly} today={today} className={styles.flagsFirst} icon={<CardIcon name="flags" />} />
        <NotesCard clientId={data.clientId} notes={data.notes} readOnly={readOnly} />
      </aside>
    </div>
    </>
  );
}

'use client';

import Link from 'next/link';
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { attentionGroups, checkClients, compareByLastName, isScanDue, todayRows, type ErrorCode } from '@caltracker/shared';
import { RunHero, RunHeroError } from '@/app/(coach)/assessments/run-hero';
import { UnreadTotalContext } from '@/app/(coach)/messages-nav-link';
import { NAV_ICONS } from '@/app/(coach)/nav-icons';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import type { GateCoach } from '@/lib/coach-gate/gate';
import { checkInput } from '@/lib/daily-check';
import { attentionCounts, attentionEntries } from '@/lib/home-attention';
import type { HomeLoad } from '@/lib/home-data';
import { liveLogByClient, trainingNow } from '@/lib/home-live';
import { recentActivity, type ActivityInput } from '@/lib/home-v2/activity';
import { loadActivityParts, loadExerciseCounts, loadHomePrefs, loadOverview, loadPausedIds, saveHomePrefs, type Overview } from '@/lib/home-v2/data';
import { DEFAULT_LAYOUT, periodLabel, periodRange, type HomeLayout, type Period, type SectionKey } from '@/lib/home-v2/layout';
import { createLayoutSaver, type LayoutChange } from '@/lib/home-v2/layout-saver';
import { collapsedSummaries } from '@/lib/home-v2/summary';
import { RowActionToast } from '@/components/row-toast';
import { MountainPage } from '@/components/ui';
import { lastMinutesByWorkout, upcomingRows } from '@/lib/home-v2/upcoming';
import { useBrowserToday } from '@/lib/local-today';
import { useUrlChoice } from '@/lib/url-state';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ClientSearch } from '../client-search';
import { HomeSkeleton } from '../home-skeleton';
import { dayFormat, LiveCard, useGreeting, useMinute } from '../home-view';
import { InsightsHomeCard } from '@/app/(coach)/insights/home-card';
import { PinnedForms } from '../pinned-forms';
import home from '../home.module.css';
import { EditHome } from './edit-home';
import { OverviewTiles, PeriodPicker } from './overview';
import { OverviewDetail, type OverviewTileKey } from './overview-detail';
import { SectionCard } from './section-card';
import { ATTENTION_FILTERS, ATTENTION_SHOWN, ActivityList, AttentionBody, QuickActions, UpcomingList, attentionView } from './sections';
import type { AttentionFilter } from '@/lib/home-attention';
import styles from './v2.module.css';

type Supabase = ReturnType<typeof createBrowserSupabase>;
type Parts = { activity: Pick<ActivityInput, 'prs' | 'exerciseNames' | 'assessments' | 'forms'> | null; paused: Set<string> };

/** Upcoming workouts shows this many rows; View schedule has the rest. */
const UPCOMING_SHOWN = 5;

const SlidersIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4" />
  </svg>
);

/** The layout's saver (lib/home-v2/layout-saver.ts): saves in order, and never over a layout it hasn't read. */
function useSaver(supabase: Supabase, workspaceId: string, userId: string) {
  return useMemo(
    () => createLayoutSaver({ load: () => loadHomePrefs(supabase, workspaceId, userId), save: (l) => saveHomePrefs(supabase, workspaceId, l) }),
    [supabase, workspaceId, userId],
  );
}

/**
 * The redesigned Home (every coach; HOME_V2_EVERYONE in lib/home-v2.ts): the coach's sections in his order,
 * each hideable and collapsible, saved per coach across devices (coach_home_prefs). `home` is the same data today's
 * Home reads; this adds the layout, the overview numbers, exercise counts and recent activity.
 */
export function HomeV2({ coach, home: data, loadedAt, onReload }: { coach: GateCoach; home: HomeLoad; loadedAt: number; onReload: () => void }) {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const today = useBrowserToday();
  const greeting = useGreeting();
  const nowMs = useMinute();
  const unread = useContext(UnreadTotalContext);
  const saver = useSaver(supabase, coach.workspaceId, coach.userId);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  const [layout, setLayout] = useState<HomeLayout | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ErrorCode | null>(null);
  const [changeError, setChangeError] = useState<ErrorCode | null>(null);
  const [errorShown, setErrorShown] = useState(0);
  const [opening, setOpening] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const refocusEdit = useRef(false);
  const changes = useRef(0);
  // The picked chip is kept in the address (?needs=), as on today's Home, so Back to Home or a reload keeps it.
  const [attentionFilter, setAttentionFilter] = useUrlChoice<AttentionFilter>('needs', ATTENTION_FILTERS, 'all');
  const [attentionAll, setAttentionAll] = useState(false);
  useEffect(() => {
    if (editing || !refocusEdit.current) return;
    refocusEdit.current = false;
    editButton.current?.focus();
  }, [editing]);
  const [overview, setOverview] = useState<{ key: string; value: Overview } | null>(null);
  const [overviewFailed, setOverviewFailed] = useState<string | null>(null);
  const [overviewTries, setOverviewTries] = useState(0);
  const [parts, setParts] = useState<Parts | null>(null);
  const [overviewOpen, setOverviewOpen] = useState<OverviewTileKey | null>(null);

  // The layout: once. A failed read shows the default layout (Home never becomes an error page over it).
  useEffect(() => {
    let active = true;
    loadHomePrefs(supabase, coach.workspaceId, coach.userId).then(
      (l) => {
        if (!active) return;
        saver.loaded(l);
        setLayout(l);
      },
      (e: unknown) => {
        console.warn(`[home] could not load the layout: ${String(e)}`);
        if (active) setLayout((l) => l ?? DEFAULT_LAYOUT);
      },
    );
    return () => {
      active = false;
    };
  }, [supabase, coach.workspaceId, coach.userId, saver]);

  // Recent activity and the paused clients (left out of Upcoming, as in the overview): again with every Home reload.
  useEffect(() => {
    let active = true;
    void Promise.all([
      loadActivityParts(supabase, coach.workspaceId).catch(() => null),
      loadPausedIds(supabase, coach.workspaceId).catch(() => new Set<string>()),
    ]).then(([activity, paused]) => active && setParts({ activity, paused }));
    return () => {
      active = false;
    };
  }, [supabase, coach.workspaceId, loadedAt]);

  // Upcoming workouts: the rows on screen, then the exercise counts of just those rows.
  const shownUpcoming = useMemo(() => {
    if (!today || !parts) return null;
    const input = checkInput(data.data, today, timeZone);
    return upcomingRows({
      workouts: input.workouts,
      clients: input.clients.filter((c) => !parts.paused.has(c.id)),
      lastMinutes: lastMinutesByWorkout(data.data.recentLogs ?? []),
      exerciseCounts: new Map(),
      today,
    }).slice(0, UPCOMING_SHOWN);
  }, [data.data, today, timeZone, parts]);
  const countKey = shownUpcoming?.map((r) => r.workoutId).join(',') ?? '';
  const [exerciseCounts, setExerciseCounts] = useState<{ key: string; value: Map<string, number> } | null>(null);
  useEffect(() => {
    if (!countKey) return;
    let active = true;
    loadExerciseCounts(supabase, countKey.split(',')).then(
      (value) => active && setExerciseCounts({ key: countKey, value }),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [supabase, countKey, loadedAt]);

  // The overview: for the coach's period, again with every Home reload.
  const period = layout?.period ?? null;
  const range = period && today ? periodRange(period, today) : null;
  const overviewKey = range ? `${range.from}|${range.to}` : null;
  useEffect(() => {
    if (!range || !overviewKey) return;
    let active = true;
    const attempt = `${overviewKey}|${loadedAt}|${overviewTries}`;
    loadOverview(supabase, coach.workspaceId, range, timeZone).then(
      (value) => {
        if (!active) return;
        setOverview({ key: overviewKey, value });
        setOverviewFailed(null);
      },
      () => active && setOverviewFailed(attempt),
    );
    return () => {
      active = false;
    };
    // `range` is new every render; its key is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, coach.workspaceId, overviewKey, timeZone, loadedAt, overviewTries]);

  // The data is from page load: when the browser's day changes, load it again.
  const lastToday = useRef(today);
  useEffect(() => {
    if (today && lastToday.current && today !== lastToday.current) onReload();
    if (today) lastToday.current = today;
  }, [today, onReload]);

  const view = useMemo(() => {
    if (!today) return null;
    const input = checkInput(data.data, today, timeZone);
    const byId = new Map(input.clients.map((c) => [c.id, c]));
    const lastScanOf = new Map(data.data.clients.map((c) => [c.id, c.lastScanOn]));
    const scansDue = input.clients
      .filter((c) => isScanDue({ joinedOn: c.joinedOn }, lastScanOf.get(c.id) ?? null, today))
      .map((c) => ({ clientId: c.id, lastScanOn: lastScanOf.get(c.id) ?? null, from: lastScanOf.get(c.id) ?? c.joinedOn }))
      .sort((x, y) => x.from.localeCompare(y.from));
    return { input, byId, scansDue, groups: attentionGroups(checkClients(input)), todayById: new Map(todayRows(input.workouts, input.clients, today).map((r) => [r.workout.id, r])) };
  }, [data.data, today, timeZone]);

  if (!today || !view || !layout) return <HomeSkeleton />;
  const { input, byId, scansDue, groups, todayById } = view;

  // A collapse or period change: on screen at once, then saved (on the layout as read; see useSaver). A failed save
  // says so in a toast; the change stays on screen and goes with the next save.
  const update = (change: LayoutChange) => {
    setLayout(change(layout));
    const n = (changes.current += 1);
    saver.apply(change).then(
      (saved) => {
        // The newest change's save has the whole layout (after a failed first read, the one read just now).
        if (n === changes.current) setLayout(saved);
        setChangeError(null);
      },
      () => {
        setChangeError('home_layout_save_failed');
        setErrorShown((n) => n + 1);
      },
    );
  };
  const toggleCollapsed = (key: SectionKey) => {
    const collapse = !layout.collapsed.includes(key);
    update((l) => ({ ...l, collapsed: collapse ? [...l.collapsed.filter((k) => k !== key), key] : l.collapsed.filter((k) => k !== key) }));
  };
  const setPeriod = (p: Period) => update((l) => ({ ...l, period: p }));
  // Edit Home opens on the layout as saved: after a failed first read it reads it now (and, if that fails too, says so
  // and stays closed), so Done never saves the default order over the coach's own.
  const openEdit = () => {
    if (opening) return;
    setOpening(true);
    saver.ready().then(
      (saved) => {
        setLayout(saved);
        setOpening(false);
        setEditing(true);
      },
      () => {
        setOpening(false);
        setChangeError('home_layout_load_failed');
        setErrorShown((n) => n + 1);
      },
    );
  };

  const headIcons = (
    <div className={styles.headIcons}>
      {/* iPad and desktop: Messages with its unread dot (an iPhone has the Messages tab). */}
      <Link href="/messages" className={`${styles.iconButton} ${styles.messages}`} aria-label={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}>
        {NAV_ICONS.messages}
        {unread > 0 ? <span className={styles.dot} aria-hidden="true" /> : null}
      </Link>
      {/* The bell beside Messages: in this header on iPad and desktop (the menu's bell steps aside), in the phone
          header on an iPhone. */}
      <NotificationBell placement="header" />
      <span className={styles.bell}>
        <NotificationBell placement="phone" />
      </span>
    </div>
  );

  if (editing) {
    // The header's icons stay where they were (Messages, the bell): the bell doesn't jump back into the menu.
    return (
      <MountainPage>
      <div className={styles.page} data-home-v2="" data-editing="">
        <div className={styles.editTop}>{headIcons}</div>
        <EditHome
          layout={layout}
          saving={saving}
          error={saveError}
          onDone={(next) => {
            setSaving(true);
            setSaveError(null);
            setLayout(next);
            saver.apply((l) => ({ ...l, order: next.order, hidden: next.hidden, collapsed: next.collapsed })).then(
              (saved) => {
                setLayout(saved);
                setSaving(false);
                setEditing(false);
                setChangeError(null);
                // Back on Home: focus returns to Edit Home (the button that opened it).
                refocusEdit.current = true;
              },
              () => {
                setSaving(false);
                setSaveError('home_layout_save_failed');
              },
            );
          }}
        />
      </div>
      </MountainPage>
    );
  }

  const cards = trainingNow(data.live, new Set(byId.keys()), nowMs);
  const liveByClient = liveLogByClient(data.live);
  const entries = attentionEntries(
    groups,
    scansDue,
    new Set(cards.map((c) => c.clientId)),
    data.formsToReview.filter((f) => byId.has(f.clientId)),
    data.assessments.filter((a) => byId.has(a.clientId)),
    data.flagChanges.flatMap((f) => {
      const c = byId.get(f.clientId);
      return c ? [{ ...f, firstName: c.firstName.trim() || 'Client' }] : [];
    }),
  );
  const counts = attentionCounts(entries);
  const attentionRowCount = attentionView(entries, counts, attentionFilter).rows.length;
  const shownCounts = exerciseCounts && exerciseCounts.key === countKey ? exerciseCounts.value : null;
  const upcoming = (shownUpcoming ?? []).map((r) => ({ ...r, exercises: r.swappedFrom ? null : (shownCounts?.get(r.workoutId) ?? null) }));
  const activity = parts?.activity
    ? recentActivity({
        clients: input.clients,
        units: coach.units,
        workouts: (data.data.recentLogs ?? []).map((l) => ({ logId: l.id, clientId: l.clientId, name: l.name, finishedAt: l.finishedAt })),
        ...parts.activity,
        nowMs: nowMs || loadedAt,
        timeZone,
      })
    : [];
  const shownOverview = overview && overview.key === overviewKey ? overview.value : null;
  const collapsed = (k: SectionKey) => layout.collapsed.includes(k);
  const toggle = (k: SectionKey) => () => toggleCollapsed(k);

  const summaries = collapsedSummaries({
    overview: shownOverview,
    upcoming: shownUpcoming ? upcoming : null,
    attentionClients: entries.length,
    activity: parts?.activity ? activity : null,
    pinned: data.formsFailed ? null : data.pins.length,
  });

  const SECTIONS: Record<SectionKey, () => ReactNode> = {
    search: () => (
      <SectionCard key="search" sectionKey="search" title="Search" collapsed={false} bare wide>
        <ClientSearch clients={[...data.data.clients].sort(compareByLastName)} hintWideOnly />
      </SectionCard>
    ),
    quick: () => (
      // No collapse control (4 Dec 2026, head coach): the two buttons share the whole row.
      <SectionCard key="quick" sectionKey="quick" title="Quick actions" collapsed={false} bare wide>
        <QuickActions />
      </SectionCard>
    ),
    assess: () => (
      // No collapse control (4 Dec 2026, head coach): the card draws its own heading and is always open.
      <SectionCard
        key="assess"
        sectionKey="assess"
        title="Run an assessment"
        collapsed={false}
        bare
        wide
        renderSelf={() =>
          data.hero ? <RunHero clients={data.hero.clients} library={data.hero.library} templates={data.hero.templates} copper /> : <RunHeroError />
        }
      />
    ),
    overview: () => (
      <SectionCard
        key="overview"
        sectionKey="overview"
        summary={summaries.overview}
        title="Client overview"
        collapsed={collapsed('overview')}
        onToggle={toggle('overview')}
        extra={<PeriodPicker period={layout.period} today={today} onChange={setPeriod} />}
        wide
      >
        <OverviewTiles
          overview={shownOverview}
          period={layout.period}
          failed={overviewFailed !== null && !shownOverview}
          onRetry={() => setOverviewTries((n) => n + 1)}
          onOpen={setOverviewOpen}
        />
        {overviewOpen && range ? (
          <OverviewDetail
            tile={overviewOpen}
            supabase={supabase}
            workspaceId={coach.workspaceId}
            range={range}
            periodText={periodLabel(layout.period)}
            today={today}
            timeZone={timeZone}
            units={coach.units}
            clients={data.data.clients}
            paused={parts?.paused ?? new Set()}
            onClose={() => setOverviewOpen(null)}
          />
        ) : null}
      </SectionCard>
    ),
    upcoming: () => (
      <SectionCard
        key="upcoming"
        sectionKey="upcoming"
        summary={summaries.upcoming}
        title="Upcoming workouts"
        collapsed={collapsed('upcoming')}
        onToggle={toggle('upcoming')}
        link={{ href: '/schedule', label: 'View schedule', short: 'Schedule' }}
      >
        <UpcomingList rows={upcoming} today={todayById} coachId={coach.userId} liveByClient={liveByClient} />
      </SectionCard>
    ),
    attention: () => (
      <SectionCard
        key="attention"
        sectionKey="attention"
        summary={summaries.attention}
        title="Needs attention"
        count={counts.all}
        collapsed={collapsed('attention')}
        onToggle={toggle('attention')}
        extra={
          attentionRowCount > ATTENTION_SHOWN && !attentionAll ? (
            <button type="button" className={styles.headLink} aria-label={`View all ${attentionRowCount}`} onClick={() => setAttentionAll(true)}>
              View all<span aria-hidden="true">&nbsp;›</span>
            </button>
          ) : null
        }
      >
        <AttentionBody
          entries={entries}
          counts={counts}
          byId={byId}
          today={today}
          filter={attentionFilter}
          onFilter={(f) => {
            setAttentionFilter(f);
            setAttentionAll(false);
          }}
          showAll={attentionAll}
        />
      </SectionCard>
    ),
    activity: () => (
      <SectionCard
        key="activity"
        sectionKey="activity"
        summary={summaries.activity}
        title="Recent activity"
        collapsed={collapsed('activity')}
        onToggle={toggle('activity')}
        link={{ href: '/activity', label: 'View all' }}
      >
        <ActivityList items={activity} failed={parts !== null && parts.activity === null} />
      </SectionCard>
    ),
    pinned: () => (
      <SectionCard
        key="pinned"
        sectionKey="pinned"
        summary={summaries.pinned}
        title="Pinned forms"
        collapsed={collapsed('pinned')}
        onToggle={toggle('pinned')}
        renderSelf={(chevron) => (
          <PinnedForms forms={data.forms} pins={data.pins} clients={data.clients} loadFailed={data.formsFailed} onRefresh={onReload} headingEnd={chevron} listClassName={styles.flatList} />
        )}
      />
    ),
  };

  return (
    <MountainPage>
    <div className={styles.page} data-home-v2="">
      <header className={styles.header}>
        <div className={home.headText}>
          <p className={home.date}>{dayFormat.format(new Date(`${today}T00:00:00Z`))}</p>
          <h1 className={home.title}>
            {greeting}
            {coach.firstName ? `, ${coach.firstName}` : ''}
          </h1>
        </div>
        {headIcons}
      </header>

      {cards.length > 0 ? (
        <section aria-labelledby="training-now-heading" className={home.section}>
          <h2 id="training-now-heading" className={home.sectionHeading}>
            <span className={home.liveDot} aria-hidden="true" />
            Training now
          </h2>
          <ul className={home.liveGrid}>
            {cards.map((l) => (
              <LiveCard key={l.id} log={l} client={byId.get(l.clientId)!} nowMs={nowMs} />
            ))}
          </ul>
        </section>
      ) : null}

      <div className={styles.grid}>{layout.order.filter((k) => !layout.hidden.includes(k)).map((k) => SECTIONS[k]())}</div>

      <InsightsHomeCard workspaceId={coach.workspaceId} />

      {/* A new failure shows the toast again, even after Dismiss (a new key). */}
      <RowActionToast key={errorShown} pending={false} error={changeError} pendingText="" />

      <div className={styles.editBar}>
        <button ref={editButton} type="button" className={styles.editButton} onClick={openEdit} aria-busy={opening || undefined}>
          <SlidersIcon />
          Edit Home
        </button>
      </div>
    </div>
    </MountainPage>
  );
}


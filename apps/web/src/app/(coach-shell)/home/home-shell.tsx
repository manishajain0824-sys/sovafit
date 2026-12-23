'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LiveRefresh } from '@/components/live-refresh';
import { RunHero, RunHeroError } from '@/app/(coach)/assessments/run-hero';
import { useCoach } from '@/lib/coach-gate/use-coach';
import { useInternalAccount } from '@/lib/coach-gate/internal-account';
import { HOME_V2_EVERYONE, homeV2On, homeV2Shown, readHomeV2Hint, writeHomeV2Hint } from '@/lib/home-v2';
import { loadHome, type HomeLoad } from '@/lib/home-data';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { HomeSkeleton } from './home-skeleton';
import { HomeView } from './home-view';
import { PinnedForms } from './pinned-forms';
import { HomeV2 } from './v2/home-v2';
import styles from './home.module.css';

type Loaded = { home: HomeLoad; at: number };

/** Home, read in the browser (lib/home-data.ts) and kept live like the server page was. */
export function HomeShell() {
  const coach = useCoach();
  const on = homeV2On({ everyone: HOME_V2_EVERYONE, internal: useInternalAccount() });
  // With HOME_V2_EVERYONE the redesigned Home shows at once for every coach: no hint, no wait for the internal answer.
  // Team-only (the flag off): today's Home at once unless this browser already knows the coach is internal
  // (lib/home-v2.ts); the answer, when it lands, switches only an internal coach (once per browser) and is remembered.
  // The hint is neither read nor written while the flag is on, so a rollback can't flash the new Home from stale hints.
  const [hint] = useState(() => !HOME_V2_EVERYONE && readHomeV2Hint(coach.userId));
  useEffect(() => {
    if (!HOME_V2_EVERYONE && on !== null) writeHomeV2Hint(coach.userId, on);
  }, [on, coach.userId]);
  const v2 = homeV2Shown(on, hint);
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    const at = Date.now();
    loadHome(supabase, coach).then(
      (home) => {
        if (!active) return;
        setFailed(null);
        setLoaded({ home, at });
      },
      (e: unknown) => active && setFailed(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      active = false;
    };
  }, [supabase, coach, reloads]);

  // As on the server page: a first load that fails shows the coach site's error page (app/(coach-shell)/error.tsx). A
  // reload that fails (live update, new day) keeps what is on screen, as router.refresh() did; the next one tries again.
  if (failed && !loaded) throw failed;
  // A live refresh keeps what's on screen until the new data lands.
  if (!loaded) return <HomeSkeleton />;
  const { home, at } = loaded;

  return (
    <>
      <LiveRefresh
        on={[
          { table: 'workout_logs', filter: `workspace_id=eq.${coach.workspaceId}` },
          { table: 'awards', filter: `workspace_id=eq.${coach.workspaceId}` },
          { table: 'client_forms', filter: `workspace_id=eq.${coach.workspaceId}` },
        ]}
        renderedAt={at}
        maxWaitMs={8000}
        onRefresh={reload}
      />
      {v2 ? (
        <HomeV2 coach={coach} home={home} loadedAt={at} onReload={reload} />
      ) : (
      <HomeView
        coachFirstName={coach.firstName}
        coachId={coach.userId}
        data={home.data}
        live={home.live}
        formsToReview={home.formsToReview}
        flagChanges={home.flagChanges}
        assessments={home.assessments}
        onStale={reload}
        top={
          <div className={styles.topWrap}>
            <div className={styles.top}>
              {home.hero ? <RunHero clients={home.hero.clients} library={home.hero.library} templates={home.hero.templates} forms={home.forms} formsFailed={home.formsFailed} onRetry={reload} picture /> : <RunHeroError />}
              <PinnedForms forms={home.forms} pins={home.pins} clients={home.clients} loadFailed={home.formsFailed} onRefresh={reload} />
            </div>
          </div>
        }
      />
      )}
    </>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PresentationStage } from '../stage';
import { useSavedPlan } from '../use-saved-plan';
import styles from '../plans-stage.module.css';

/** Full screen where the browser allows it (not iPhone; iPad Safari has none for pages). */
function FullScreenButton() {
  const [on, setOn] = useState(false);
  // Only rendered once the page has loaded in the browser, so document is there.
  const [can] = useState(() => document.fullscreenEnabled === true);
  useEffect(() => {
    const change = () => setOn(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  if (!can) return null;
  return (
    <button type="button" className={styles.fullscreen} onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
      {on ? 'Exit full screen' : 'Full screen'}
    </button>
  );
}

/** The presentation: the latest saved version, no editing controls, Esc or Exit goes back to Coaching Plans. */
export function PresentView() {
  const { state } = useSavedPlan();
  const [exitHref] = useState('/plans');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc first leaves the browser's own full screen; this only handles the page.
      if (e.key === 'Escape' && !document.fullscreenElement) window.location.assign(exitHref);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exitHref]);

  if (state.kind === 'loading') return <div className={styles.presentEmpty} aria-busy="true" role="status"><span className={styles.srOnly}>Loading</span></div>;
  const exit = (
    <Link href={exitHref} className={styles.exit} aria-label="Exit presentation" data-ph-safe="">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      Exit
    </Link>
  );
  if (!state.plan) {
    return (
      <main className={styles.presentEmpty}>
        <h1>Nothing to present yet</h1>
        <p>Start your coaching plans from the sample, then present them here.</p>
        {exit}
      </main>
    );
  }
  return (
    <main>
      <PresentationStage doc={state.plan.doc} chrome={
          <>
            {exit}
            <FullScreenButton />
          </>
        } />
    </main>
  );
}

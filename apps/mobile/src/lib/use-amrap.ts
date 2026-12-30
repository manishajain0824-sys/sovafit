// One AMRAP block's actions and clock check for the logging screen (AMRAP plan, section 5; the screen is PR 5). Every
// action is one change of the stored log, saved at once (use-active-log's `amrap`): Edit is pause, then reps, then the
// start after the countdown, one save each. The rules are @caltracker/shared's; this only wires them to the phone.
//
// The clock-change check runs once a second only while the app stays in the foreground with this AMRAP running: it
// compares the phone's clock with performance.now() and fixes the AMRAP clock when they drift more than 2 s apart (a
// clock changed by hand or by the network). Every return to the foreground takes a new baseline and fixes nothing
// from the gap, so an AMRAP that ran out while the phone was locked still ends at its real end (amrapTick).
import {
  applyAmrapEnd,
  endAmrap,
  pauseAmrap,
  resumeAmrap,
  saveAmrap,
  setRoundReps,
  startAmrap,
  tapRound,
  type AmrapEndDraft,
  type ClockBaseline,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { amrapTick } from './active-log-logic';
import { useActiveLog } from './use-active-log';

/** How often the clock-change and time-up check runs. */
export const AMRAP_CHECK_MS = 1000;

export type AmrapActions = {
  start: () => Promise<WorkoutLogDoc | null>;
  tap: () => Promise<WorkoutLogDoc | null>;
  pause: () => Promise<WorkoutLogDoc | null>;
  resume: () => Promise<WorkoutLogDoc | null>;
  /** Edit opens: the clock pauses first (its own save). A paused clock is left as it is. */
  beginEdit: () => Promise<WorkoutLogDoc | null>;
  /** Edit's reps (its own save). */
  setReps: (reps: readonly number[]) => Promise<WorkoutLogDoc | null>;
  /** The clock really starts again after the 3-2-1 (or Skip): its own save, and the end notification is set again. */
  startAfterCountdown: () => Promise<WorkoutLogDoc | null>;
  end: () => Promise<WorkoutLogDoc | null>;
  applyEnd: (draft: AmrapEndDraft) => Promise<WorkoutLogDoc | null>;
  save: () => Promise<WorkoutLogDoc | null>;
};

const now = () => Date.now();
const mono = () => performance.now();

export function useAmrap(blockId: string): AmrapActions {
  const { log, amrap } = useActiveLog();
  // Going: started, not stopped and not ended, also when its time has run out (the check below ends it then).
  const st = log?.status === 'in_progress' ? (log.blocks.find((b) => b.id === blockId)?.amrap?.state ?? null) : null;
  const running = st !== null && st.startedAt !== null && st.endedAt === null && st.runAt !== null;
  const logRef = useRef(log);
  logRef.current = log;
  const base = useRef<ClockBaseline | null>(null);

  useEffect(() => {
    base.current = null;
    if (!running) return;
    // Any move out of the foreground or back: the next check takes a new baseline.
    const sub = AppState.addEventListener('change', () => {
      base.current = null;
    });
    const timer = setInterval(() => {
      const shown = logRef.current;
      if (AppState.currentState !== 'active' || !shown) {
        base.current = null;
        return;
      }
      const wall = now();
      const m = mono();
      const before = base.current;
      const r = amrapTick(shown, before, wall, m);
      base.current = r.base;
      // Saved only when the check changed something (a clock fix, or time up), worked out again on the stored log.
      if (r.log !== shown) void amrap((l) => amrapTick(l, before, wall, m).log, false);
    }, AMRAP_CHECK_MS);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [running, amrap]);

  return useMemo(() => {
    // The time is taken when the finger lifts, not when the queued save runs (a slow store must not move it).
    const at = (fn: (l: WorkoutLogDoc, t: number) => WorkoutLogDoc) => () => {
      const t = now();
      return amrap((l) => fn(l, t));
    };
    const resume = at((l, t) => resumeAmrap(l, blockId, t));
    return {
      start: at((l, t) => startAmrap(l, blockId, t)),
      tap: at((l, t) => tapRound(l, blockId, t)),
      pause: at((l, t) => pauseAmrap(l, blockId, t)),
      resume,
      beginEdit: at((l, t) => pauseAmrap(l, blockId, t)),
      setReps: (reps) => {
        const t = now();
        return amrap((l) => setRoundReps(l, blockId, reps, t));
      },
      startAfterCountdown: resume,
      end: at((l, t) => endAmrap(l, blockId, t)),
      applyEnd: (draft) => {
        const t = now();
        return amrap((l) => applyAmrapEnd(l, blockId, draft, t));
      },
      save: at((l, t) => saveAmrap(l, blockId, t)),
    };
  }, [amrap, blockId]);
}

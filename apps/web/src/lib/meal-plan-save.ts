// New meal plan: the Save chain as one pure, testable runner (no React, no server calls of its own).
// S1 saves the plan, S2 assigns it, S3 puts the plan into the client's own weekly plan ("Make this ... weekly plan").
// A Save that fails half way is retried from the step that failed (answer 5): steps already done are remembered by `sig`,
// which is the form as it was when Save was pressed. A second press while one is running does nothing (double click).
import type { ErrorCode } from '@caltracker/shared';

type Failed = { ok: false; code: ErrorCode };
export type StepResult<T = object> = ({ ok: true } & T) | Failed;

export type ChainInput = {
  /** The form as it is now; the memory of done steps only applies to the same form. */
  sig: string;
  s1: () => Promise<StepResult<{ planId: string }>>;
  /** Who S2 assigns. Called once, after S1 worked (it needs to know whether the plan has new content). */
  ids: () => string[];
  s2: (planId: string, ids: string[]) => Promise<StepResult>;
  /** Null when "Make this ... weekly plan" is not on. */
  s3: ((planId: string) => Promise<StepResult>) | null;
};

export type ChainOutcome =
  | { kind: 'ok'; planId: string }
  | { kind: 'busy' }
  /** S1 failed: nothing was saved. `code` is a database refusal, or null when the call itself failed (connection). */
  | { kind: 's1'; code: ErrorCode | null }
  | { kind: 's2'; planId: string; assigning: number; code: ErrorCode | null }
  | { kind: 's3'; planId: string; code: ErrorCode | null };

type Memo = { sig: string; planId: string; ids: string[]; s2: boolean; s3: boolean };

/** A call that may throw (dropped connection) becomes a failure with no code, so "Saving..." never sticks. */
async function guarded<T extends { ok: boolean }>(call: () => Promise<T>): Promise<T | { ok: false; code: null }> {
  try {
    return await call();
  } catch {
    return { ok: false, code: null };
  }
}

export function createSaveRunner() {
  let memo: Memo | null = null;
  let busy = false;
  return {
    /** What a retry would skip (for tests). */
    done: () => (memo ? { s1: true, s2: memo.s2, s3: memo.s3 } : null),
    async run(i: ChainInput): Promise<ChainOutcome> {
      if (busy) return { kind: 'busy' };
      busy = true;
      try {
        let m = memo?.sig === i.sig ? memo : null;
        if (m === null) {
          memo = null;
          const one = await guarded(i.s1);
          if (!one.ok) return { kind: 's1', code: one.code };
          const ids = i.ids();
          m = { sig: i.sig, planId: one.planId, ids, s2: ids.length === 0, s3: i.s3 === null };
          memo = m;
        }
        if (!m.s2) {
          const two = await guarded(() => i.s2(m.planId, m.ids));
          if (!two.ok) return { kind: 's2', planId: m.planId, assigning: m.ids.length, code: two.code };
          m.s2 = true;
        }
        if (!m.s3 && i.s3) {
          const three = await guarded(() => i.s3!(m.planId));
          if (!three.ok) return { kind: 's3', planId: m.planId, code: three.code };
          m.s3 = true;
        }
        return { kind: 'ok', planId: m.planId };
      } finally {
        busy = false;
      }
    },
  };
}

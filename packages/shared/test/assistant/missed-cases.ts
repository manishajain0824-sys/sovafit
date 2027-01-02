/**
 * One planned workout of a client who joined `joined` days from today, and what Home and Sova must both call it.
 * Run through Home's rule (meanings.test.ts) and Sova's (apps/web/src/lib/sova/reads.test.ts). `row` is what
 * assistant_read_week returns for it: supabase/tests/assistant_week_swaps.test.sql checks the same cases by name.
 */
export type MissedCase = {
  name: string;
  /** Days from today: -2 is two days ago. */
  day: number;
  joined?: number;
  /** The planned workout's own log. */
  own?: 'completed' | 'in_progress' | 'discarded';
  /** A swap the client finished in its place, or only chose. */
  swap?: 'done' | 'chosen';
  row: { done: boolean; left_undone: boolean };
  word: 'done' | 'missed' | 'planned';
};

const DONE = { done: true, left_undone: false };
const UNDONE = { done: false, left_undone: true };

export const MISSED_CASES: MissedCase[] = [
  { name: 'finished', day: -2, own: 'completed', row: DONE, word: 'done' },
  { name: 'nothing done', day: -2, row: UNDONE, word: 'missed' },
  { name: 'discarded', day: -2, own: 'discarded', row: UNDONE, word: 'missed' },
  { name: 'started only', day: -2, own: 'in_progress', row: UNDONE, word: 'missed' },
  { name: 'swap done', day: -2, swap: 'done', row: DONE, word: 'done' },
  { name: 'swap chosen', day: -2, swap: 'chosen', row: { done: false, left_undone: false }, word: 'planned' },
  { name: 'swap chosen, then the planned one started', day: -2, own: 'in_progress', swap: 'chosen', row: UNDONE, word: 'missed' },
  { name: 'swap chosen, then the planned one finished', day: -2, own: 'completed', swap: 'chosen', row: DONE, word: 'done' },
  { name: 'today', day: 0, row: UNDONE, word: 'planned' },
  { name: 'today, swap done', day: 0, swap: 'done', row: DONE, word: 'done' },
  { name: 'the day before joining', day: -3, joined: -2, row: UNDONE, word: 'planned' },
  { name: 'the day of joining', day: -2, joined: -2, row: UNDONE, word: 'missed' },
];

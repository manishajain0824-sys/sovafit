// Logger v2's workout overview: what each exercise row shows for its progress (owner, 2 Dec 2026). Pure, so tested;
// the counts come from shared exerciseSetProgress (the footer's counting rule).
import type { StartItem } from './log-flow-model';

/** "2/3" once started, "×3" before, ✓ once all ticked; the words VoiceOver reads for it. */
export function rowProgress(item: Pick<StartItem, 'count' | 'progress'>): { text: string; complete: boolean; spoken: string } {
  const { done, total, started, complete } = item.progress;
  const sets = (n: number) => `${n} ${n === 1 ? 'set' : 'sets'}`;
  if (complete) return { text: '✓', complete: true, spoken: `all ${sets(total)} done` };
  if (started) return { text: `${done}/${total}`, complete: false, spoken: `${done} of ${sets(total)} done` };
  return { text: item.count, complete: false, spoken: `${item.count.replace('×', '')} ${item.count === '×1' ? 'set' : 'sets'}` };
}

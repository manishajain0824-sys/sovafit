/** A calendar workout's live log: someone has it in progress now. `mine`: the signed-in coach is logging it. */
export type LiveLogRef = { id: string; mine: boolean };

export type WorkoutLink = { label: 'View' | 'Continue' | 'Watch live' | 'Open'; href: string };

type LinkInput = { id: string; logId?: string | null | undefined; inProgress?: boolean | undefined; liveLog?: LiveLogRef | undefined };

/**
 * Where a client's planned workout opens from the Training tab's calendar cards, as on Home's Today rows (todayAction):
 * a done one at its log; one in progress at the live log, Continue for the coach's own session and Watch live for the
 * client's (#43: it used to open the editor, whatever was live); anything else in the editor.
 */
export function workoutLink(clientId: string, w: LinkInput): WorkoutLink {
  if (w.logId) return { label: 'View', href: `/clients/${clientId}/logs/${w.logId}` };
  if (w.inProgress && w.liveLog) {
    return w.liveLog.mine
      ? { label: 'Continue', href: `/clients/${clientId}/log/${w.id}` }
      : { label: 'Watch live', href: `/clients/${clientId}/logs/${w.liveLog.id}` };
  }
  return { label: 'Open', href: `/clients/${clientId}/workouts/${w.id}` };
}

/**
 * The Next workout card's two buttons (#45): View, the plan (or the live log while someone is logging it), and Log,
 * the session page for today's or a missed workout. The session page shows whatever is live for that workout: the
 * client's log in progress (to watch or take over), the coach's own session to carry on, or a new session (#43). No Log
 * on a later day (it can't be logged yet) or once done.
 */
export function nextCardActions(clientId: string, w: LinkInput & { date: string }, today: string): { view: string; log: string | null } {
  if (w.logId) return { view: `/clients/${clientId}/logs/${w.logId}`, log: null };
  const live = w.inProgress && w.liveLog ? w.liveLog : null;
  return {
    view: live ? `/clients/${clientId}/logs/${live.id}` : `/clients/${clientId}/workouts/${w.id}`,
    log: live || w.date <= today ? `/clients/${clientId}/log/${w.id}` : null,
  };
}

// Reads the client's finished logs with their sets, for the preview's History. RLS limits it to their own rows.
import { fetchRecentFinishedLogs } from './log-api';
import type { HistorySession } from './preview-history';

/** Recent finished logs read to find this workout's sessions. */
const LOOKBACK = 40;

export async function fetchPreviewSessions(): Promise<HistorySession[]> {
  const logs = await fetchRecentFinishedLogs(LOOKBACK);
  return logs.flatMap((doc) => (doc.finishedAt ? [{ finishedAt: doc.finishedAt, doc }] : []));
}

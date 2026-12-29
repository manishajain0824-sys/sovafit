import { reportVersionFacts, type ReportVersionFacts, type ReportVersionRow } from '@caltracker/shared';
import { createServerSupabase } from '@/lib/supabase/server';

/** How many reports' versions are read at once. A page holds at most 100 reports; four keeps the database calm. */
export const VERSION_READ_LIMIT = 4;

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;
type Rpc = Pick<Supabase, 'rpc'>;

export type VersionReport = { id: string; createdAt: string; messageId: string | null; body: string | null };
export type VersionMessage = { editedAt: string | null; deletedAt: string | null };

/**
 * The number for the report's line, read as the signed-in coach through chat_report_earlier_words.
 *   a facts object  there are edits
 *   'none'          no line: never edited, a report made by a coach (the database refuses it), or the versions are gone
 *   null            the read failed: the line says just "Edited"
 * Only the number and "after the report" leave this function; the words are dropped here.
 */
export type VersionRead = ReportVersionFacts | 'none' | null;

export async function readVersionFacts(db: Rpc, report: VersionReport, message: VersionMessage | undefined): Promise<VersionRead> {
  if (!report.messageId || !message) return 'none';
  if (message.editedAt == null) return 'none';
  try {
    const { data, error } = await db.rpc('chat_report_earlier_words', { p_report_id: report.id });
    if (error) return error.code === '42501' ? 'none' : null;
    const rows: ReportVersionRow[] = (data ?? []).map((r) => ({ body: r.body, replacedAt: r.replaced_at }));
    const facts = reportVersionFacts({ rows, deletedAt: message.deletedAt, reportedAt: report.createdAt, reportedBody: report.body, editedAt: message.editedAt });
    return facts.edits > 0 ? facts : 'none';
  } catch {
    return null;
  }
}

/** Reads for many reports with at most `limit` running at once. Results keep the order of `reports`. */
export async function readAllVersionFacts(
  db: Rpc,
  reports: readonly VersionReport[],
  messageOf: (id: string) => VersionMessage | undefined,
  limit = VERSION_READ_LIMIT,
): Promise<Map<string, VersionRead>> {
  const out = new Map<string, VersionRead>();
  let next = 0;
  const worker = async () => {
    while (next < reports.length) {
      const r = reports[next++]!;
      out.set(r.id, await readVersionFacts(db, r, r.messageId ? messageOf(r.messageId) : undefined));
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, reports.length) }, worker));
  return out;
}

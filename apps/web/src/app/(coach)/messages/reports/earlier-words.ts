'use server';

import { reportVersionRows, type ReportVersionLine } from '@caltracker/shared';
import { fail } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import type { Outcome } from '../actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The earlier versions of a reported message, read on the coach's tap. Takes only a report id. The database decides:
 * chat_report_earlier_words and the row policies run as this coach (no service role), and any refusal, a report of
 * another workspace or one made by a coach included, looks like any other failure. No words or ids go to error reports.
 */
export async function loadReportEarlierWords(reportId: string): Promise<Outcome<{ rows: ReportVersionLine[] }>> {
  const where = 'action:messages.loadReportEarlierWords';
  const { workspaceId } = await requireCoach();
  if (typeof reportId !== 'string' || !UUID.test(reportId)) return fail('request_invalid', where);
  const failed = () => fail('report_earlier_words_failed', where);
  try {
    const supabase = await createServerSupabase();
    const report = await supabase
      .from('chat_reports')
      .select('id, group_message_id, target_body, created_at')
      .eq('id', reportId)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (report.error || !report.data || !report.data.group_message_id) return failed();
    const versions = await supabase.rpc('chat_report_earlier_words', { p_report_id: reportId });
    if (versions.error) return failed();
    const message = await supabase
      .from('group_messages')
      .select('body, sender_id, deleted_at, deleted_by, edited_at')
      .eq('id', report.data.group_message_id)
      .maybeSingle();
    if (message.error || !message.data) return failed();
    const m = message.data;
    const deleted = m.deleted_at != null;
    const rows = reportVersionRows({
      rows: (versions.data ?? []).map((v) => ({ body: v.body, replacedAt: v.replaced_at })),
      reportedBody: report.data.target_body ?? '',
      reportedAt: report.data.created_at,
      deletedAt: m.deleted_at,
      deletedBy: deleted ? (m.deleted_by === m.sender_id ? 'sender' : 'coach') : null,
      // The words in the chat now are read only for a message that is still there.
      currentBody: deleted ? null : m.body,
      editedAt: m.edited_at,
    });
    return { ok: true, rows };
  } catch {
    return failed();
  }
}

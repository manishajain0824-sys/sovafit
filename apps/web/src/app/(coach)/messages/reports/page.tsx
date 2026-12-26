import type { Metadata } from 'next';
import Link from 'next/link';
import { REPORT_REASON_LABELS, memberName, photoCountLabel, postAge, reportCardParts, reportDeletedSentence, reportEditedLabel, wordsCameLater, type ReportReason } from '@caltracker/shared';
import { Card, ParentLink } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { renderTime } from '@/lib/live-refresh';
import { pageTitle } from '@/lib/page-titles';
import { createServerSupabase } from '@/lib/supabase/server';
import styles from '../group.module.css';
import { EarlierVersions } from './earlier-versions';
import { ChatReportActions } from './report-actions';
import { readAllVersionFacts } from './report-versions';

export const metadata: Metadata = pageTitle('Reports', 'Messages');

/** Reported group chat messages (the community has its own queue). Open reports first. */
export default async function ChatReportsPage() {
  const coach = await requireCoach();
  const supabase = await createServerSupabase();
  const now = renderTime();
  const reports = await supabase
    .from('chat_reports')
    .select('id, group_id, group_message_id, reporter_id, target_author_id, target_body, target_image_count, reason, note, created_at, resolved_at, resolution')
    .eq('workspace_id', coach.workspaceId)
    .order('resolved_at', { ascending: false, nullsFirst: true })
    .order('created_at', { ascending: false })
    .limit(100);
  if (reports.error) throw new Error(`Could not load reports: ${reports.error.message}`);
  const ids = [...new Set(reports.data.flatMap((r) => [r.reporter_id, r.target_author_id]).filter((x): x is string => Boolean(x)))];
  const profiles = ids.length ? await supabase.from('profiles').select('id, first_name, last_name').in('id', ids) : { data: [], error: null };
  const names = new Map((profiles.data ?? []).map((p) => [p.id, memberName({ firstName: p.first_name, lastName: p.last_name })]));
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? 'Former member') : 'Former member');
  // The reported messages as stored now, to tell a deleted one (the report keeps its words).
  const messageIds = [...new Set(reports.data.map((r) => r.group_message_id).filter((x): x is string => Boolean(x)))];
  // edited_at comes with the edit migration. A database that does not have it yet (42703): read again without it, so the
  // page works as before and shows no edited line.
  let stored = messageIds.length ? await supabase.from('group_messages').select('id, sender_id, deleted_at, deleted_by, edited_at').in('id', messageIds) : { data: [], error: null };
  if (stored.error?.code === '42703') {
    const plain = await supabase.from('group_messages').select('id, sender_id, deleted_at, deleted_by').in('id', messageIds);
    stored = { data: (plain.data ?? []).map((m) => ({ ...m, edited_at: null })), error: plain.error } as typeof stored;
  }
  if (stored.error) throw new Error(`Could not load reported messages: ${stored.error.message}`);
  const messageOf = new Map((stored.data ?? []).map((m) => [m.id, { deletedAt: m.deleted_at, deletedBy: m.deleted_by, senderId: m.sender_id, editedAt: m.edited_at }]));
  const groups = await supabase.from('group_chats').select('id, name').eq('workspace_id', coach.workspaceId);
  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
  const open = reports.data.filter((r) => !r.resolved_at);
  const closed = reports.data.filter((r) => r.resolved_at);
  // Only the number of edits and "after the report" reach the page's output; the earlier words load on a tap.
  const versions = await readAllVersionFacts(
    supabase,
    open.map((r) => ({ id: r.id, createdAt: r.created_at, messageId: r.group_message_id, body: r.target_body })),
    (id) => messageOf.get(id),
  );

  return (
    <div className={styles.reports}>
      <ParentLink href="/messages" label="Messages" />
      <h2 className={styles.reportsTitle}>Reports</h2>
      <p className={styles.caption}>Group messages your clients reported. Remove them, or keep them if they’re fine.</p>
      <h3 className={styles.sectionTitle}>Open ({open.length})</h3>
      {open.length === 0 ? <p className={styles.caption}>Nothing to review.</p> : null}
      {open.map((r) => {
        const card = reportCardParts({ body: r.target_body, imageCount: r.target_image_count, note: r.note, message: r.group_message_id ? (messageOf.get(r.group_message_id) ?? null) : null });
        const author = nameOf(r.target_author_id);
        const msg = r.group_message_id ? messageOf.get(r.group_message_id) : undefined;
        // Photos only when reported, words added later: the message is not "without words" any more.
        const laterWords = wordsCameLater({ reportedBody: r.target_body, reportedAt: r.created_at, editedAt: msg?.editedAt ?? null });
        const read = versions.has(r.id) ? versions.get(r.id)! : 'none';
        const editedLine = read === 'none' ? null : reportEditedLabel(read);
        return (
          <Card key={r.id}>
            <article aria-label={`Report about ${author}’s message`} data-testid="chat-report" className={styles.form}>
              <p className={styles.caption}>
                {nameOf(r.reporter_id)} reported {author}’s message
                {r.group_id ? ` in ${groupName.get(r.group_id) ?? 'a group'}` : ''}{' '}<span className={styles.nowrap}>· {postAge(r.created_at, now)}</span>
              </p>
              <p className={styles.reason}>{REPORT_REASON_LABELS[r.reason as ReportReason] ?? r.reason}</p>
              {card.note ? <p className={styles.caption}>“{card.note}”</p> : null}
              {card.words || card.photos > 0 ? (
                <blockquote className={styles.quote}>
                  {card.words}
                  {card.photos > 0 ? <span className={card.words ? styles.caption : undefined}>{card.words ? ' · ' : ''}{photoCountLabel(card.photos)}</span> : null}
                </blockquote>
              ) : null}
              {editedLine ? <EarlierVersions reportId={r.id} label={editedLine} /> : null}
              {card.senderDeleted ? (
                <p className={styles.deletedNote} data-testid="report-deleted">
                  <strong>{author} deleted this message.</strong> It’s gone from the chat.
                  {card.wordsStay ? ' The words stay in this report only, so you can still act on it.' : card.photos > 0 && !laterWords ? ` ${reportDeletedSentence(card.photos)}` : ''}
                </p>
              ) : null}
              {card.coachRemoved ? (
                <p className={styles.deletedNote} data-testid="report-removed">
                  <strong>This message was already removed.</strong>
                </p>
              ) : null}
              {!r.group_message_id ? <p className={styles.caption}>Already deleted.</p> : r.group_id && !card.senderDeleted && !card.coachRemoved ? <p className={styles.caption}><Link href={`/messages/group/${r.group_id}`}>Open the group</Link></p> : null}
              <ChatReportActions reportId={r.id} handledOnly={card.senderDeleted || card.coachRemoved} />
            </article>
          </Card>
        );
      })}
      {closed.length > 0 ? (
        <>
          <h3 className={styles.sectionTitle}>Handled</h3>
          {closed.map((r) => (
            <p key={r.id} className={styles.caption}>
              {nameOf(r.target_author_id)}’s message: {r.resolution === 'removed' ? 'removed' : 'kept'} · {REPORT_REASON_LABELS[r.reason as ReportReason] ?? r.reason}
            </p>
          ))}
        </>
      ) : null}
    </div>
  );
}

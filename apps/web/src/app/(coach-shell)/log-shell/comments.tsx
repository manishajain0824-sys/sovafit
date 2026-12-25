'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useState, useTransition } from 'react';
import { DiscardPrompt } from '@/lib/use-unsaved-guard';
import { ReloadButton } from '@/components/reload-button';
import { Button, ErrorText, TextAreaField } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { LocalDateTime } from '@/app/(coach-shell)/activity/local-date-time';
import { useAfterAction } from '@/lib/page-refresh';
import { addComment, deleteComment } from '@/app/(coach)/clients/[clientId]/logs/[logId]/actions';
import styles from './log.module.css';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';

export type CommentView = { id: string; body: string; createdAt: string; authorName: string; mine: boolean };

export function Comments({ logId, clientName, comments }: { logId: string; clientName: string; comments: CommentView[] }) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const completeReview = useAnalyticsTask('review_workout');
  const afterAction = useAfterAction();

  function run(action: () => ReturnType<typeof addComment>, onOk?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        const outcome = await action();
        if (!outcome.ok) setError(outcome.code);
        else {
          completeReview();
          // Busy until the comment list on screen has it (a shell page reads it again), then clear the box.
          await afterAction();
          onOk?.();
        }
      } catch (e) {
        setError(failureCode(e, 'save_offline'));
      }
    });
  }

  return (
    <section className={styles.section} aria-label="Comments">
      <h2 className={styles.sectionHeading}>Comments</h2>
      {comments.length === 0 ? <p className={styles.caption}>No comments yet.</p> : null}
      <ul className={styles.comments}>
        {comments.map((c) => (
          <li key={c.id} className={styles.comment}>
            <p className={styles.commentMeta}>
              {c.authorName} · <LocalDateTime iso={c.createdAt} />
            </p>
            <p className={styles.commentBody}>{c.body}</p>
            {c.mine ? (
              <button
                type="button"
                className={styles.smallButton}
                disabled={pending}
                onClick={() => setDeleting(c.id)}
              >
                Delete comment
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <TextAreaField label="Comment" value={body} maxLength={1000} rows={3} placeholder="Great work today. Next time try 62.5 kg." onChange={(e) => setBody(e.target.value)} />
      <div className={styles.saveBar}>
        {error ? <ErrorText code={error} /> : null}
        {error === 'stale_deploy' ? <ReloadButton className={styles.smallButton} /> : null}
        <Button pending={pending} onClick={() => run(() => addComment({ logId, body }), () => setBody(''))}>
          {pending ? 'Posting…' : 'Post comment'}
        </Button>
      </div>
      {deleting ? (
        <DiscardPrompt
          historyId="delete-comment"
          title="Delete this comment?"
          message={`${clientName.trim().split(/\s+/)[0] || 'The client'} won’t see it any more.`}
          keepLabel="Keep it"
          goLabel="Delete"
          onAnswer={(go) => {
            const id = deleting;
            setDeleting(null);
            if (go) run(() => deleteComment(id));
          }}
        />
      ) : null}
    </section>
  );
}

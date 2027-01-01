'use client';

import type { ErrorCode } from '@caltracker/shared';
import Link from 'next/link';
import { Fragment, useEffect, useId, useRef, useState, useTransition } from 'react';
import { COMMENT_BODY_MAX, buildThreads, canEditComment, cardText, checkCommentEdit, countComments, postAge, splitLinks, type CommunityCard, type Units } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { SharpPhoto } from '@/components/sharp-photo';
import { StickerImg } from '@/components/sticker-img';
import { MoreMenu } from '@/components/more-menu';
import { Button, Chip, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { addComment, deleteComment, deletePost, editComment, setPinned, type CommunityOutcome } from './actions';
import type { FeedComment, FeedPost } from './data';
import { ReactionBar } from './reaction-bar';
import { useConfirm } from './use-confirm';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import styles from './community.module.css';

/** Post text with http(s) links made clickable (opened in a new tab, without passing the page along). */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((s, i) =>
        s.kind === 'link' ? (
          <a key={i} href={s.href} target="_blank" rel="noopener noreferrer nofollow">
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

/** The sentence about the poster is the headline; the workout's name and counts are small text under it. */
function CardView({ card, units, authorName }: { card: CommunityCard; units: Units; authorName: string }) {
  const t = cardText(card, units, authorName);
  return (
    <div className={styles.shareCard} data-testid="share-card">
      {t.stickerKey ? (
        <StickerImg stickerKey={t.stickerKey} size={72} alt="" className={t.shiny ? styles.shiny : undefined} />
      ) : null}
      <div className={styles.shareCardText}>
        {t.badge ? <p className={styles.shareBadge}>{t.badge}</p> : null}
        <p className={styles.shareTitle} data-testid="share-card-headline">
          {t.title}
        </p>
        {t.lines.map((l, i) => (
          <p key={`${i}-${l}`} className={styles.shareLine}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

/** A pushpin line icon (decorative: the word "Pinned" or the menu label carries the meaning). */
function PinIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M9 4h6l-1 6 4 4H6l4-4z" />
      <path d="M12 14v7" />
    </svg>
  );
}

function CommentIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  );
}

export function PostCard({
  post,
  viewer,
  units,
  now,
}: {
  post: FeedPost;
  viewer: { userId: string; name: string };
  units: Units;
  now: number;
}) {
  const [error, setError] = useState<ErrorCode | null>(null);
  const [comment, setComment] = useState('');
  // The box as it is now, for a send that ends later: it must not clear words typed meanwhile.
  const latest = useRef(comment);
  useEffect(() => {
    latest.current = comment;
  }, [comment]);
  // The comment being answered: the next comment sent is a reply to it.
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string; threadId: string } | null>(null);
  // The comment being edited in its own row (Esc or Cancel leaves it as it was).
  const [editing, setEditing] = useState<{ id: string; original: string; text: string } | null>(null);
  // Comments start folded; the one comment button ("💬 3", or "Comment") opens them with the reply box under them.
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const commentsId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  // Opening goes straight to the reply box when there's nothing to read yet, or with a mouse. On a touch screen with
  // comments to read, the keyboard stays down so it doesn't cover them.
  const wantsFocus = useRef(false);
  useEffect(() => {
    if (open && wantsFocus.current) inputRef.current?.focus({ preventScroll: true });
    wantsFocus.current = false;
  }, [open]);

  // Answering a comment moves the cursor into the reply box that opens under its thread.
  const replyId = replyingTo?.id;
  useEffect(() => {
    if (replyId) inputRef.current?.focus();
  }, [replyId]);

  const run = (action: () => Promise<CommunityOutcome>, after?: () => void) =>
    startTransition(async () => {
      setError(null);
      const r = await action();
      if (!r.ok) setError(r.code);
      else after?.();
    });
  const confirm = useConfirm();
  const removePost = () =>
    confirm.ask({
      title: 'Delete this post?',
      body: 'It goes for everyone in the community, with its photos, comments and reactions.',
      confirmLabel: 'Delete post',
      onConfirm: () => deletePost(post.id),
      historyId: `delete-post-${post.id}`,
    });
  const count = countComments(post.comments);
  const threads = buildThreads(post.comments);
  // A typed comment isn't lost to Back or a link without asking.
  const guard = useUnsavedGuard(comment.trim() !== '', { title: 'Discard comment?', message: 'Your comment isn’t posted yet.' });

  const commentForm = (
      <form
        className={styles.commentForm}
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addComment(post.id, comment, replyingTo?.id),
            () => {
              if (latest.current !== comment) return;
              setComment('');
              setReplyingTo((prev) => (prev === replyingTo ? null : prev));
            },
          );
        }}
      >
        {replyingTo ? (
          <p className={styles.replyingTo} data-testid="replying-to">
            Replying to <strong>{replyingTo.name}</strong>
            <button type="button" className={styles.replyButton} aria-label="Cancel reply" onClick={() => setReplyingTo(null)}>
              ✕
            </button>
          </p>
        ) : null}
        <label className={styles.commentLabel}>
          <span className={styles.visuallyHidden}>{replyingTo ? `Reply to ${replyingTo.name}` : `Comment on ${post.authorName}’s post`}</span>
          <input
            ref={inputRef}
            className={styles.commentInput}
            value={comment}
            maxLength={COMMENT_BODY_MAX}
            placeholder={replyingTo ? 'Add a reply…' : 'Write a comment…'}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        <Button type="submit" variant="secondary" size="compact" disabled={pending || !comment.trim()} disabledReason="Write a comment first" phSafe>
          Send
        </Button>
      </form>
  );

  const renderComment = (c: FeedComment, reply: boolean, replies: FeedComment[] = []) => (
            <li key={c.id} className={cx(reply ? styles.reply : styles.comment, replyingTo?.id === c.id && styles.replyingParent)} data-replying={replyingTo?.id === c.id ? 'true' : undefined}>
              <div className={styles.commentTop}>
                <CoachAvatar url={null} name={c.authorName} seed={c.authorId} />
                {editing?.id === c.id ? (
                  <form
                    className={styles.commentEdit}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const check = checkCommentEdit(editing.original, editing.text, COMMENT_BODY_MAX);
                      if (check.status !== 'ok') return;
                      run(
                        () => editComment(c.id, check.body),
                        // Words typed while it was saving stay in the box, now compared with what was saved.
                        () => setEditing((prev) => (prev?.id !== c.id ? prev : prev.text === editing.text ? null : { ...prev, original: check.body })),
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  >
                    <p className={styles.editingCaption}>
                      <strong>{c.authorName}</strong> · Editing comment
                    </p>
                    <label className={styles.commentLabel}>
                      <span className={styles.visuallyHidden}>Edit {c.authorName}’s comment</span>
                      <textarea
                        className={styles.commentEditInput}
                        value={editing.text}
                        maxLength={COMMENT_BODY_MAX}
                        rows={3}
                        autoFocus
                        onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                      />
                    </label>
                    <div className={styles.commentEditActions}>
                      <Button type="button" variant="secondary" size="compact" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="compact"
                        className={styles.saveButton}
                        disabled={pending || checkCommentEdit(editing.original, editing.text, COMMENT_BODY_MAX).status !== 'ok'}
                        disabledReason={editing.text.trim() ? 'No changes yet' : 'Write a comment first'}
                        phSafe
                      >
                        Save
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className={styles.commentText}>
                    <p className={styles.commentBody}>
                      <strong>{c.authorName}</strong>{c.authorId === post.authorId ? <span className={styles.authorPill}>Author</span> : null} {c.mentionName ? <><strong>@{c.mentionName}</strong>{' '}</> : null}<LinkedText text={c.body} />
                    </p>
                    <p className={styles.caption}>
                      <time dateTime={c.createdAt}>{postAge(c.createdAt, now)}</time>
                      {c.editedAt ? <span> · edited</span> : null}
                    </p>
                  </div>
                )}
                <MoreMenu
                  label={`More for ${c.authorName}’s comment`}
                  disabled={pending}
                  preferUp
                  items={[
                    ...(canEditComment({ userId: viewer.userId, isCoach: true }, c.authorId)
                      ? [{ label: 'Edit comment', onSelect: () => setEditing({ id: c.id, original: c.body, text: c.body }) }]
                      : []),
                    {
                      label: 'Delete comment…',
                      danger: true,
                      onSelect: () => {
                        confirm.ask({
                          title: 'Delete this comment?',
                          body: `${c.authorName}’s comment goes for everyone.`,
                          confirmLabel: 'Delete comment',
                          onConfirm: () => deleteComment(c.id),
                          historyId: `delete-comment-${c.id}`,
                        });
                      },
                    },
                  ]}
                />
              </div>
              <div className={styles.commentActions}>
                <ReactionBar target={{ commentId: c.id }} rows={c.reactions} viewer={viewer} label={`Reactions to ${c.authorName}’s comment`} quietWhenEmpty />
                <button
                  type="button"
                  className={styles.replyButton}
                  onClick={() => {
                    // Answering a reply goes under the same comment (the database records who was answered).
                    setReplyingTo({ id: c.id, name: c.authorName, threadId: c.parentId ?? c.id });
                  }}
                >
                  Reply
                </button>
              </div>
              {replies.length > 0 ? <ul className={styles.replies} aria-label={`Replies to ${c.authorName}`}>{replies.map((r) => renderComment(r, true))}</ul> : null}
              {replyingTo && replyingTo.threadId === (c.parentId ?? c.id) && !reply ? <div className={styles.replyFormHere}>{commentForm}</div> : null}
            </li>
  );
  return (
    <article className={styles.post} id={`post-${post.id}`} aria-label={`Post by ${post.authorName}`} data-testid="community-post">
      <header className={styles.postHeader}>
        <CoachAvatar url={post.authorAvatarUrl} name={post.authorName} seed={post.authorId} />
        <div className={styles.postWho}>
          <p className={styles.postAuthor}>
            {post.authorName} {post.authorIsCoach ? <Chip tone="info">Coach</Chip> : null}
          </p>
          <p className={styles.postMeta}>
            {post.pinnedAt ? (
              <span className={styles.pinned}>
                <PinIcon />
                <span>Pinned</span>
                <span aria-hidden="true"> ·</span>
              </span>
            ) : null}
            <time dateTime={post.createdAt}>{postAge(post.createdAt, now)}</time>
            {post.reported ? (
              <>
                <span aria-hidden="true"> ·</span>
                <Chip tone="warning">Reported</Chip>
                <Link href="/community/reports" className={styles.reviewLink}>
                  Review
                </Link>
              </>
            ) : null}
          </p>
        </div>
        <MoreMenu
          label="More for this post"
          disabled={pending}
          items={[
            { label: post.pinnedAt ? 'Unpin' : 'Pin to top', icon: <PinIcon size={18} />, onSelect: () => run(() => setPinned(post.id, !post.pinnedAt)) },
            { label: 'Delete post…', danger: true, onSelect: removePost },
          ]}
        />
      </header>

      {post.body ? (
        <p className={styles.postBody}>
          <LinkedText text={post.body} />
        </p>
      ) : null}
      {post.card ? <CardView card={post.card} units={units} authorName={post.authorName} /> : null}
      {post.images.length > 0 ? (
        // Each photo whole, at its own shape, one under the other (no crop); very tall ones are capped at 80% of the window.
        <ul className={styles.photoStack} aria-label="Photos">
          {post.images.map((img, i) => (
            <li key={img.id}>
              {img.fullUrl ? (
                <a className={styles.photoLink} href={img.fullUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open photo ${i + 1} full size`}>
                  <SharpPhoto full={img.fullUrl} thumb={img.thumbUrl ?? undefined} alt={`Photo ${i + 1}`} width={img.width} height={img.height} maxHeight="80vh" />
                </a>
              ) : (
                <span className={styles.caption}>Photo unavailable</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className={styles.postActions}>
        <ReactionBar target={{ postId: post.id }} rows={post.reactions} viewer={viewer} label={`Reactions to ${post.authorName}’s post`} quietWhenEmpty />
        <button
          type="button"
          className={styles.commentButton}
          aria-expanded={open}
          aria-controls={commentsId}
          onClick={() => {
            wantsFocus.current = !open && (post.comments.length === 0 || window.matchMedia('(pointer: fine)').matches);
            setOpen((o) => !o);
          }}
        >
          <CommentIcon />
          {count > 0 ? (
            <span>
              {count}
              <span className={styles.visuallyHidden}>{count === 1 ? ' comment' : ' comments'}</span>
            </span>
          ) : (
            <span>Comment</span>
          )}
        </button>
      </div>

      <div id={commentsId} className={styles.thread} hidden={!open}>
      {open && count > 0 ? (
        <ul className={styles.comments} aria-label="Comments">
          {threads.map((t) => (
            <Fragment key={t.comment.id}>
              {t.comment.deletedAt ? (
                <li key={t.comment.id} className={styles.comment}>
                  <p className={styles.caption}>Comment deleted</p>
                  {t.replies.length > 0 ? <ul className={styles.replies}>{t.replies.map((r) => renderComment(r, true))}</ul> : null}
                  {replyingTo?.threadId === t.comment.id ? <div className={styles.replyFormHere}>{commentForm}</div> : null}
                </li>
              ) : (
                renderComment(t.comment, false, t.replies)
              )}
            </Fragment>
          ))}
        </ul>
      ) : null}

      {open && !replyingTo ? commentForm : null}
      </div>
      {error ? <ErrorText code={error} /> : null}
      {confirm.dialog}
      {guard.prompt}
    </article>
  );
}

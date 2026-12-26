'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, ErrorText } from '@/components/ui';
import { MAX_PHOTOS, type ErrorCode } from '@caltracker/shared';
import { canSendDraft } from './model';
import { isTouchDevice } from '@/lib/touch-device';
import styles from './messages.module.css';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import { readMessageDraft, writeMessageDraft } from '@/lib/message-draft';

export type Draft = { body: string; files: File[] };
type Photo = { file: File; url: string };

const BODY_MAX = 4000;

/**
 * The reply box: Enter sends and Shift+Enter adds a line on a computer; on a phone or iPad Return adds a line and Send sends; 📎 adds up to 4 photos (2 in a group) shown as removable thumbnails.
 * `initialBody` starts the box with text (and focuses it at the end), e.g. "Reply about this meal" from the Food tab.
 * `draftKey` names this conversation's unsent text in sessionStorage (lib/message-draft): it comes back after Back,
 * switching conversations or a reload, and goes once sent (or on sign-out). Nothing is lost, so leaving never asks.
 */
export function Composer({
  onSend,
  initialBody = '',
  draftKey,
  maxPhotos = MAX_PHOTOS,
  placeholder = 'Write a message',
}: {
  onSend: (draft: Draft) => void;
  initialBody?: string | undefined;
  draftKey?: string | undefined;
  maxPhotos?: number | undefined;
  /** The hint in the empty box; a group says "Message the group". */
  placeholder?: string | undefined;
}) {
  const [body, setBody] = useState(initialBody.slice(0, BODY_MAX));
  // Starts when the coach begins typing, so just opening a thread is not counted as a reply given up.
  const completeReply = useAnalyticsTask('reply_message', body.trim().length > 0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<ErrorCode | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const latestPhotos = useRef(photos);
  useEffect(() => {
    latestPhotos.current = photos;
  });
  // Object URLs are released when the box goes away.
  useEffect(() => () => latestPhotos.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  // A pre-filled reply is ready to type into: focus it with the caret after the text.
  const startsFilled = useRef(initialBody !== '');
  useEffect(() => {
    const el = area.current;
    if (!startsFilled.current || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  // The kept draft comes back after the first render (the server can't see sessionStorage). A ?about= reply keeps
  // the draft only when it was written from that same start.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !draftKey) return;
    restored.current = true;
    const kept = readMessageDraft(draftKey);
    if (kept === null || (initialBody !== '' && !kept.startsWith(initialBody))) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is only readable after hydration
    setBody(kept.slice(0, BODY_MAX));
    requestAnimationFrame(grow);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  useEffect(() => {
    if (draftKey && restored.current) writeMessageDraft(draftKey, body === initialBody ? '' : body);
  }, [draftKey, body, initialBody]);

  const canSend = canSendDraft(body, photos.length, initialBody);

  function grow() {
    const el = area.current;
    if (!el) return;
    // Up to 6 lines (the CSS max-height), then it scrolls.
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const picked = [...list];
    const images = picked.filter((f) => f.type.startsWith('image/'));
    const room = maxPhotos - photos.length;
    if (images.length < picked.length) setError('message_photos_only');
    else if (images.length > room) setError(maxPhotos === MAX_PHOTOS ? 'message_photo_limit' : 'group_photo_limit');
    else setError(null);
    setPhotos((prev) => [...prev, ...images.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    if (picker.current) picker.current.value = '';
  }

  function removePhoto(url: string) {
    URL.revokeObjectURL(url);
    setPhotos((prev) => prev.filter((p) => p.url !== url));
    setError(null);
  }

  function submit() {
    if (!canSend) return;
    completeReply();
    if (draftKey) writeMessageDraft(draftKey, '');
    onSend({ body, files: photos.map((p) => p.file) });
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setBody('');
    setError(null);
    requestAnimationFrame(() => {
      if (area.current) area.current.style.height = 'auto';
      area.current?.focus();
    });
  }

  return (
    <form
      className={styles.composer}
      // On an iPhone the floating Menu button would sit on Add photos; the thread's Back leaves the screen.
      data-no-menu-button=""
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {photos.length > 0 ? (
        <ul className={styles.thumbs} aria-label="Photos to send">
          {photos.map((p, i) => (
            <li key={p.url} className={styles.thumb}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
              <img src={p.url} alt={`Photo ${i + 1}`} />
              <button type="button" className={styles.thumbRemove} aria-label={`Remove photo ${i + 1}`} onClick={() => removePhoto(p.url)}>
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <ErrorText code={error} className={styles.error} /> : null}
      <div className={styles.composerRow}>
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} aria-label="Choose photos" />
        <button
          type="button"
          className={styles.attach}
          aria-label="Add photos"
          disabled={photos.length >= maxPhotos}
          onClick={() => picker.current?.click()}
        >
          <span aria-hidden="true">📎</span>
        </button>
        <textarea
          ref={area}
          className={styles.input}
          rows={1}
          maxLength={BODY_MAX}
          aria-label="Message"
          placeholder={placeholder}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            grow();
          }}
          onKeyDown={(e) => {
            // A phone or iPad (with a keyboard too): Return is a new line, Send sends. A computer: Enter sends.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouchDevice()) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button type="submit" size="compact" className={styles.send} disabled={!canSend} disabledReason="Type a message or add a photo first" phSafe>
          Send
        </Button>
      </div>
    </form>
  );
}

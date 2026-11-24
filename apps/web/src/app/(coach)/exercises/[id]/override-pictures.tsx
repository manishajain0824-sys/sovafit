'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ErrorCode, OverridePicture } from '@caltracker/shared';
import { AdaptiveDialog, Button, Chip, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { PhotoError } from '@/lib/image-resize';
import { PhotoTooLargeError, discardOverridePictures, uploadOverridePicture } from '@/lib/exercise-photos';
import { invalidateExerciseIndex } from '@/lib/exercise-index';
import type { SignedOverridePicture } from '@/lib/exercise-override-photos';
import { restoreDefaultPictures, saveOverridePictures } from '../actions';
import styles from './override-pictures.module.css';

const SLOT_NAMES = ['Start', 'End'] as const;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

type Props = {
  workspaceId: string;
  workspaceName: string;
  exerciseId: string;
  name: string;
  /** CalTracker's illustrations (public links), start then end. */
  defaultUrls: string[];
  /** The coach's own pictures for this workspace (signed links). Empty = the defaults show. */
  pictures: SignedOverridePicture[];
};

type Failure = { code: ErrorCode; text?: string };

function failureOf(e: unknown): Failure {
  if (e instanceof PhotoTooLargeError) return { code: 'exercise_photo_too_large' };
  if (e instanceof PhotoError) return { code: 'photo_prepare_failed', text: e.message };
  return { code: 'exercise_photo_failed' };
}

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
    </svg>
  );
}

/**
 * The Pictures card on a built-in exercise (board EX1): CalTracker's illustrations ("CalTracker" tag, Replace
 * pictures) or the coach's own photos ("Yours" tag, Replace, Use default pictures). Their photos show everywhere in
 * their workspace, clients included, and never in another workspace.
 */
export function OverridePictures({ workspaceId, workspaceName, exerciseId, name, defaultUrls, pictures }: Props) {
  const router = useRouter();
  const [replacing, setReplacing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState('');
  const yours = pictures.length > 0;
  const shown = yours ? pictures.map((p) => p.url) : defaultUrls;

  function changed(message: string) {
    setStatus(message);
    invalidateExerciseIndex();
    router.refresh();
  }

  return (
    <section aria-labelledby="pictures-heading" className={styles.card}>
      <div className={styles.head}>
        <h2 id="pictures-heading" className={styles.heading}>
          Pictures
        </h2>
        {yours ? (
          <Chip tone="achievement" phSafe data-testid="pictures-tag">Yours</Chip>
        ) : (
          <Chip tone="neutral" phSafe data-testid="pictures-tag">CalTracker</Chip>
        )}
      </div>
      {shown.length > 0 ? (
        <ul className={styles.slots} aria-label={`Pictures of ${name}`}>
          {shown.slice(0, 2).map((url, i) => (
            <li key={url} className={styles.slot}>
              {/* eslint-disable-next-line @next/next/no-img-element -- plain img keeps the app host-agnostic (no image optimizer) */}
              <img src={url} alt={`${name}, ${SLOT_NAMES[i]?.toLowerCase() ?? 'start'} position`} className={yours ? styles.photo : styles.illustration} />
              <span className={styles.slotName}>{SLOT_NAMES[i]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.hint}>No pictures yet.</p>
      )}
      {yours ? <p className={styles.hint}>Clients in {workspaceName || 'your business'} see these.</p> : null}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => setReplacing(true)} phSafe>
          <UploadIcon /> {yours ? 'Replace' : 'Replace pictures'}
        </Button>
        {yours ? (
          <Button variant="quiet" onClick={() => setConfirming(true)} phSafe>
            Use default pictures
          </Button>
        ) : null}
      </div>
      <p role="status" className={styles.srOnly}>
        {status}
      </p>
      {replacing ? (
        <ReplaceDialog
          workspaceId={workspaceId}
          exerciseId={exerciseId}
          name={name}
          initial={pictures}
          onClose={() => setReplacing(false)}
          onSaved={() => changed('Pictures saved.')}
        />
      ) : null}
      {confirming ? (
        <UseDefaultDialog exerciseId={exerciseId} onClose={() => setConfirming(false)} onDone={() => changed('Default pictures back.')} />
      ) : null}
    </section>
  );
}

/** A slot in the Replace dialog: a saved picture, a new upload (local preview), or one still uploading. */
type Slot =
  | { kind: 'saved'; picture: OverridePicture; preview: string }
  | { kind: 'new'; picture: OverridePicture; preview: string }
  | { kind: 'uploading'; preview: string };

function ReplaceDialog({
  workspaceId,
  exerciseId,
  name,
  initial,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  exerciseId: string;
  name: string;
  initial: SignedOverridePicture[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [slots, setSlots] = useState<(Slot | null)[]>(() => [0, 1].map((i) => {
    const p = initial[i];
    return p ? { kind: 'saved', picture: { path: p.path, thumbPath: p.thumbPath }, preview: p.thumbUrl } : null;
  }));
  const [picking, setPicking] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  // Every picture uploaded while the dialog is open: the ones not saved are deleted when it closes.
  const uploaded = useRef<OverridePicture[]>([]);
  const kept = useRef<Set<string>>(new Set());
  const previews = useRef<string[]>([]);
  const closed = useRef(false);

  useEffect(() => {
    const urls = previews.current;
    const files = uploaded.current;
    const keep = kept.current;
    closed.current = false;
    return () => {
      closed.current = true;
      for (const u of urls) URL.revokeObjectURL(u);
      void discardOverridePictures(files.filter((p) => !keep.has(p.path)));
    };
  }, []);

  const uploading = slots.some((s) => s?.kind === 'uploading');
  const filled = slots.filter((s): s is Exclude<Slot, { kind: 'uploading' }> => s !== null && s.kind !== 'uploading');
  const dirty = slots.some((s, i) => (s?.kind === 'saved' ? s.picture.path : null) !== (initial[i]?.path ?? null) || s?.kind === 'new');

  async function pick(index: number, file: File) {
    const preview = URL.createObjectURL(file);
    previews.current.push(preview);
    setError(null);
    setSlots((prev) => prev.map((s, i) => (i === index ? { kind: 'uploading', preview } : s)));
    try {
      const picture = await uploadOverridePicture(workspaceId, exerciseId, file);
      // Closed while it uploaded: the clean-up already ran, so this one goes now.
      if (closed.current) {
        void discardOverridePictures([picture]);
        return;
      }
      uploaded.current.push(picture);
      setSlots((prev) => prev.map((s, i) => (i === index && s?.kind === 'uploading' && s.preview === preview ? { kind: 'new', picture, preview } : s)));
    } catch (e) {
      setError(failureOf(e));
      setSlots((prev) => prev.map((s, i) => (i === index && s?.kind === 'uploading' && s.preview === preview ? null : s)));
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    // One picture in the End slot only becomes the start picture.
    const pictures = filled.map((s) => s.picture);
    let out: Awaited<ReturnType<typeof saveOverridePictures>>;
    try {
      out = await saveOverridePictures(exerciseId, pictures);
    } catch {
      // Unknown outcome (the row may be saved): never delete these files on close; a stray file is the safer leak.
      for (const p of pictures) kept.current.add(p.path);
      setSaving(false);
      setError({ code: 'exercise_photo_failed' });
      return;
    }
    if (!out.ok) {
      setSaving(false);
      setError({ code: out.code });
      return;
    }
    for (const p of pictures) kept.current.add(p.path);
    onSaved();
    setSaving(false);
    await ref.current?.close();
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="replace-pictures"
      title="Replace pictures"
      titleSafe
      describedBy={hintId}
      dirty={dirty}
      busy={saving}
      stackFooterOnPhone
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={saving} phSafe>
            Cancel
          </Button>
          <Button onClick={() => void save()} pending={saving} disabled={uploading || filled.length === 0 || !dirty} phSafe>
            {saving ? 'Saving…' : 'Save pictures'}
          </Button>
        </>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className={styles.file}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="override-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const index = picking;
          e.target.value = '';
          if (f && index !== null) void pick(index, f);
        }}
      />
      <ul className={styles.pickSlots} aria-label={`New pictures of ${name}`}>
        {slots.map((s, i) => {
          const label = SLOT_NAMES[i] ?? 'Start';
          const open = () => {
            setPicking(i);
            inputRef.current?.click();
          };
          return (
            <li key={label} className={styles.pickSlot}>
              {s ? (
                <div className={styles.pickFrame}>
                  <button type="button" className={styles.pickButton} onClick={open} disabled={s.kind === 'uploading' || saving} aria-label={`Change ${label.toLowerCase()} photo`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local preview or signed link */}
                    <img src={s.preview} alt="" className={s.kind === 'uploading' ? styles.pickImgBusy : styles.pickImg} />
                  </button>
                  {s.kind === 'uploading' ? (
                    <span className={styles.uploading} role="status">
                      Uploading
                      <span className={styles.bar} aria-hidden="true" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={styles.remove}
                      onClick={() => setSlots((prev) => prev.map((x, j) => (j === i ? null : x)))}
                      disabled={saving}
                      aria-label={`Remove ${label.toLowerCase()} photo`}
                    >
                      ×
                    </button>
                  )}
                </div>
              ) : (
                <button type="button" className={styles.empty} onClick={open} disabled={saving} data-testid={`add-${label.toLowerCase()}-photo`}>
                  <span aria-hidden="true" className={styles.plus}>+</span>
                  Add {label.toLowerCase()} photo
                </button>
              )}
              <span className={styles.pickFoot}>
                <span className={styles.slotName}>{label}</span>
                <span className={styles.pickNote}>{s && s.kind !== 'uploading' ? 'Tap to change' : i === 1 ? 'optional' : ''}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p id={hintId} className={styles.hint}>
        Photos only. One is enough.
      </p>
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </AdaptiveDialog>
  );
}

function UseDefaultDialog({ exerciseId, onClose, onDone }: { exerciseId: string; onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="use-default-pictures"
      role="alertdialog"
      describedBy={bodyId}
      title="Use default pictures?"
      titleSafe
      busy={pending}
      stackFooterOnPhone
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button
            variant="danger"
            pending={pending}
            phSafe
            onClick={() => {
              setPending(true);
              setError(null);
              void restoreDefaultPictures(exerciseId).then(
                async (out) => {
                  setPending(false);
                  if (!out.ok) {
                    setError(out.code);
                    return;
                  }
                  onDone();
                  await ref.current?.close();
                },
                () => {
                  setPending(false);
                  setError('exercise_photo_failed');
                },
              );
            }}
          >
            {pending ? 'Switching…' : 'Use default pictures'}
          </Button>
        </>
      }
    >
      <p id={bodyId}>Your photos are deleted. Your clients see CalTracker&apos;s pictures again.</p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

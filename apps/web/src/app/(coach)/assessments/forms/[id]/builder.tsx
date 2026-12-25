'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FORM_MAX_QUESTIONS,
  FORM_MAX_SECTIONS,
  FORM_NAME_MAX,
  FORM_SECTION_HELP_MAX,
  addQuestion,
  addFormSection,
  deleteFormSection,
  duplicateQuestion,
  duplicateFormSection,
  moveQuestion,
  moveQuestionToSection,
  moveFormSection,
  newQuestion,
  placeQuestion,
  questionCount,
  renameFormSection,
  withSectionHelp,
  sectionShort,
  updateQuestion,
  type ErrorCode,
  type FormDoc,
  type FormQuestion,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, PageHeader, PhoneActionBar, type AdaptiveDialogHandle } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { CheckIcon, CopyIcon, DragIcon, EyeIcon } from '@/components/forms/form-icons';
import { FormPreview } from '@/components/forms/form-preview';
import { AnswerChips, QuestionTags } from '@/components/forms/question-tags';
import { failureCode, isStaleDeployError } from '@/lib/action-errors';
import { reloadAfterDeploy, reloadingForDeploy } from '@/lib/page-draft';
import { RestoredNote, usePageDraft } from '@/lib/use-page-draft';
import { useMediaQuery } from '@/lib/use-media-query';
import { useQuestionUndo } from './question-undo';
import { createForm, deleteForm, saveForm } from '../actions';
import { QuestionDialog } from './question-dialog';
import styles from './builder.module.css';

/** stopped: autosave gave up after a few tries (Retry); stale: changed in another tab or by another coach (Reload). */
type SaveState = { kind: 'saved' } | { kind: 'saving' } | { kind: 'stopped'; code: ErrorCode } | { kind: 'stale' };
type Editing = { sectionId: string; question: FormQuestion; isNew: boolean } | null;
type Asking = { kind: 'section'; mode: 'add' | 'rename'; sectionId?: string } | { kind: 'deleteFormSection'; sectionId: string } | { kind: 'deleteForm' } | null;

const AUTOSAVE_MS = 700;
/** Waits before each automatic retry of a failed save; then it stops and offers Retry. */
const RETRY_MS = [2000, 8000, 30000];

/**
 * The form builder (boards QN2–QN4). Every change saves itself a moment later ("All changes saved"; PO decision: the
 * builder autosaves, no Save button). Forms already sent keep their own frozen copy, so editing never changes one.
 * Phone and iPad pick a section with chips; desktop with the Sections list on the left. A question opens Edit question
 * (QN3); ⋯ moves, duplicates and deletes; the drag handle reorders (pointer), ⋯ Move up / down does the same by keyboard.
 */
export function FormBuilder({ id, initialName, initialDoc, initialSavedAt }: { id: string; initialName: string; initialDoc: FormDoc; initialSavedAt: string }) {
  const router = useRouter();
  const phone = useMediaQuery('(max-width: 599.98px)');
  const [name, setName] = useState(initialName);
  const [doc, setDoc] = useState(initialDoc);
  const [sectionId, setSectionId] = useState(initialDoc.sections[0]?.id ?? '');
  const [save, setSave] = useState<SaveState>({ kind: 'saved' });
  const [editing, setEditing] = useState<Editing>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [previewing, setPreviewing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleted, setDeleted] = useState(false);
  useEffect(() => {
    if (deleted && asking === null) router.replace('/assessments/forms');
  }, [deleted, asking, router]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ErrorCode | null>(null);

  // Autosave: the latest name + document go out AUTOSAVE_MS after the last change, one save at a time. Each save says
  // which version it builds on (savedAt), so a change made elsewhere is never overwritten. A failed save is tried
  // again a few times (backing off, reported once), then autosave stops and offers Retry.
  const latest = useRef({ name, doc });
  const savedAt = useRef(initialSavedAt);
  // The same, for the draft below (read while rendering).
  const [savedVersion, setSavedVersion] = useState(initialSavedAt);
  const dirty = useRef(false);
  const inFlight = useRef(false);
  const failures = useRef(0);
  const stopped = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The retry timer calls the current flush through this (a callback can't schedule itself).
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const flush = useCallback(async () => {
    if (inFlight.current || !dirty.current || stopped.current) return;
    inFlight.current = true;
    dirty.current = false;
    setSave({ kind: 'saving' });
    const { name: n, doc: d } = latest.current;
    let retryIn: number | null = null;
    try {
      const r = await saveForm(id, { name: n.trim() || 'Untitled form', doc: d }, { expected: savedAt.current, retry: failures.current > 0 });
      if (r.ok) {
        savedAt.current = r.savedAt;
        setSavedVersion(r.savedAt);
        failures.current = 0;
        if (!dirty.current) setSave({ kind: 'saved' });
      } else if (r.code === 'form_changed_elsewhere') {
        stopped.current = true;
        setSave({ kind: 'stale' });
      } else {
        dirty.current = true;
        retryIn = RETRY_MS[failures.current] ?? null;
        failures.current += 1;
        if (retryIn === null || r.code !== 'form_save_failed') {
          stopped.current = true;
          setSave({ kind: 'stopped', code: r.code });
        }
      }
    } catch (e) {
      dirty.current = true;
      // After a deploy no retry can work: reload once to pick up the new version; the draft brings the changes back.
      if (isStaleDeployError(e) && reloadAfterDeploy()) {
        stopped.current = true;
        return;
      }
      retryIn = RETRY_MS[failures.current] ?? null;
      failures.current += 1;
      if (retryIn === null) {
        stopped.current = true;
        setSave({ kind: 'stopped', code: failureCode(e, 'form_save_failed') });
      }
    } finally {
      inFlight.current = false;
      if (!stopped.current && dirty.current && timer.current === null) {
        timer.current = setTimeout(() => {
          timer.current = null;
          void flushRef.current();
        }, retryIn ?? AUTOSAVE_MS);
      }
    }
  }, [id]);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  const tick = useCallback(() => {
    timer.current = null;
    void flush();
  }, [flush]);
  const retryNow = () => {
    stopped.current = false;
    failures.current = 0;
    dirty.current = true;
    void flush();
  };
  const change = (next: { name?: string; doc?: FormDoc }) => {
    if (next.name !== undefined) setName(next.name);
    if (next.doc !== undefined) setDoc(next.doc);
    latest.current = { name: next.name ?? latest.current.name, doc: next.doc ?? latest.current.doc };
    dirty.current = true;
    if (stopped.current) return;
    setSave({ kind: 'saving' });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(tick, AUTOSAVE_MS);
  };
  // Changes not autosaved yet survive a reload, a deploy's automatic one included (lib/page-draft.ts). The base is
  // the version the last save reached, so a draft of an older version is never put back over a newer one.
  const draftValue = useMemo(() => ({ name, doc }), [name, doc]);
  const draft = usePageDraft<{ name: string; doc: FormDoc }>({
    scope: `form:${id}`,
    base: savedVersion,
    value: draftValue,
    dirty: save.kind !== 'saved',
    parse: (raw) => {
      const v = raw as { name?: unknown; doc?: unknown } | null;
      return v && typeof v.name === 'string' && v.doc && typeof v.doc === 'object' && Array.isArray((v.doc as { sections?: unknown }).sections)
        ? { name: v.name, doc: v.doc as FormDoc }
        : null;
    },
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, when the draft comes back from storage
    if (draft.kept) change(draft.kept);
    // Once, when the draft comes back (change is a fresh function each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.kept]);
  // Leaving with a save still to go: warn, and try to send it.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (reloadingForDeploy()) return;
      if (!dirty.current && !inFlight.current) return;
      void flush();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [flush]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current) void flush();
    },
    [flush],
  );

  const section = doc.sections.find((s) => s.id === sectionId) ?? doc.sections[0];
  const full = questionCount(doc) >= FORM_MAX_QUESTIONS;

  const startQuestion = (sid = section?.id) => {
    if (!sid || full) return;
    setEditing({ sectionId: sid, question: newQuestion(doc, 'single'), isNew: true });
  };

  const run = async (fn: () => Promise<{ ok: true; id?: string } | { ok: false; code: ErrorCode }>, after: (id?: string) => void) => {
    setActionError(null);
    try {
      const r = await fn();
      if (!r.ok) return setActionError(r.code);
      after(r.id);
    } catch (e) {
      setActionError(failureCode(e, 'form_save_failed'));
    }
  };

  const formMenu = (
    <MoreMenu
      label="More for this form"
      items={[
        ...(phone
          ? [
              { label: 'Preview', onSelect: () => setPreviewing(true) },
              ...(doc.sections.length < FORM_MAX_SECTIONS ? [{ label: '+ Section', onSelect: () => setAsking({ kind: 'section', mode: 'add' }) }] : []),
            ]
          : []),
        {
          label: 'Duplicate',
          onSelect: () =>
            void run(async () => {
              await flush();
              return createForm(id);
            }, (newId) => router.push(`/assessments/forms/${newId}`)),
        },
        { label: 'Delete…', onSelect: () => setAsking({ kind: 'deleteForm' }), danger: true },
      ]}
    />
  );

  const savedNote =
    save.kind === 'stale' ? (
      <span className={`${styles.saved} ${styles.savedError}`} role="status">
        ⚠ Changed elsewhere
        <button type="button" className={styles.retry} onClick={() => window.location.reload()}>
          Reload
        </button>
      </span>
    ) : save.kind === 'stopped' ? (
      <span className={`${styles.saved} ${styles.savedError}`} role="status">
        ⚠ Couldn&apos;t save
        <button type="button" className={styles.retry} onClick={retryNow}>
          Retry
        </button>
      </span>
    ) : save.kind === 'saving' ? (
      <span className={styles.saved} role="status">
        <span className={styles.savedDot} aria-hidden="true" />
        Saving…
      </span>
    ) : (
      <span className={styles.saved} role="status">
        <CheckIcon size={13} />
        All changes saved
      </span>
    );

  const sectionMenu = (sid: string) => {
    const i = doc.sections.findIndex((s) => s.id === sid);
    return (
      <MoreMenu
        label="More for this section"
        items={[
          { label: 'Rename', onSelect: () => setAsking({ kind: 'section', mode: 'rename', sectionId: sid }) },
          ...(i > 0 ? [{ label: 'Move up', onSelect: () => change({ doc: moveFormSection(doc, sid, -1) }) }] : []),
          ...(i < doc.sections.length - 1 ? [{ label: 'Move down', onSelect: () => change({ doc: moveFormSection(doc, sid, 1) }) }] : []),
          ...(doc.sections.length < FORM_MAX_SECTIONS && !full
            ? [
                {
                  label: 'Duplicate',
                  onSelect: () => {
                    const r = duplicateFormSection(doc, sid);
                    change({ doc: r.doc });
                    setSectionId(r.id);
                  },
                },
              ]
            : []),
          ...(doc.sections.length > 1 ? [{ label: 'Delete…', onSelect: () => setAsking({ kind: 'deleteFormSection', sectionId: sid }), danger: true }] : []),
        ]}
      />
    );
  };

  // "Deleted … · Undo": the delete has already autosaved; Undo puts the question back and saves again.
  const undo = useQuestionUndo(doc, () => latest.current.doc, (d) => change({ doc: d }), phone);

  const questionMenu = (q: FormQuestion, i: number, count: number) => (
    <MoreMenu
      label={`More for ${q.title}`}
      items={[
        { label: 'Edit', onSelect: () => setEditing({ sectionId: section!.id, question: q, isNew: false }) },
        ...(i > 0 ? [{ label: 'Move up', onSelect: () => change({ doc: moveQuestion(doc, q.id, -1) }) }] : []),
        ...(i < count - 1 ? [{ label: 'Move down', onSelect: () => change({ doc: moveQuestion(doc, q.id, 1) }) }] : []),
        ...doc.sections
          .filter((s) => s.id !== section!.id)
          .map((s) => ({ label: `Move to ${sectionShort(s)}`, onSelect: () => change({ doc: moveQuestionToSection(doc, q.id, s.id) }) })),
        ...(full ? [] : [{ label: 'Duplicate', onSelect: () => change({ doc: duplicateQuestion(doc, q.id).doc }) }]),
        { label: 'Delete', onSelect: () => undo.deleteQuestion(q.id), danger: true },
      ]}
    />
  );

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <PageHeader
          back={{ href: '/assessments/forms', label: 'Forms' }}
          title={
            renaming ? (
              <input
                className={styles.titleInput}
                aria-label="Form name"
                autoFocus
                value={name}
                maxLength={FORM_NAME_MAX}
                onChange={(e) => change({ name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
                }}
                onBlur={() => {
                  setRenaming(false);
                  if (name.trim() === '') change({ name: 'Untitled form' });
                }}
              />
            ) : (
              <button type="button" className={styles.titleButton} onClick={() => setRenaming(true)} aria-label={`Rename ${name}`}>
                {name}
              </button>
            )
          }
          action={phone ? undefined : savedNote}
          more={phone ? formMenu : undefined}
        />
        {phone ? savedNote : null}
      </div>

      <div className={styles.toolbar}>
        <Button variant="secondary" size="compact" onClick={() => setPreviewing(true)} phSafe>
          <EyeIcon size={15} /> Preview
        </Button>
        {doc.sections.length < FORM_MAX_SECTIONS ? (
          <Button variant="secondary" size="compact" onClick={() => setAsking({ kind: 'section', mode: 'add' })} phSafe>
            + Section
          </Button>
        ) : null}
        <Button variant="create" size="compact" onClick={() => startQuestion()} data-undo-fallback="" disabledReason={full ? `Up to ${FORM_MAX_QUESTIONS} questions` : undefined} phSafe>
          + Question
        </Button>
        <span className={styles.grow} />
        {formMenu}
      </div>
      {actionError ? <ErrorText code={actionError} /> : null}
      <RestoredNote draft={draft} />

      <ul className={styles.chips} aria-label="Sections">
        {doc.sections.map((s) => (
          <li key={s.id}>
            <button type="button" className={styles.chip} aria-current={s.id === section?.id} onClick={() => setSectionId(s.id)}>
              {sectionShort(s)}
              <span className={styles.chipCount}>{s.questions.length}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className={styles.body}>
        <nav className={styles.nav} aria-label="Sections">
          <p className={styles.navTitle}>SECTIONS</p>
          {doc.sections.map((s) => (
            <button key={s.id} type="button" className={styles.navItem} aria-current={s.id === section?.id} onClick={() => setSectionId(s.id)}>
              <span className={styles.drag}>
                <DragIcon size={14} />
              </span>
              <span className={styles.navName}>
                {s.title}
                <span style={{ fontSize: 'var(--ct-size-caption)', fontWeight: 'var(--ct-weight-caption)', color: 'var(--ct-ink-muted)' }}>
                  {`${s.questions.length} ${s.questions.length === 1 ? 'question' : 'questions'}`}
                </span>
              </span>
            </button>
          ))}
          {doc.sections.length < FORM_MAX_SECTIONS ? (
            <button type="button" className={`${styles.navItem} ${styles.navAdd}`} onClick={() => setAsking({ kind: 'section', mode: 'add' })}>
              + Section
            </button>
          ) : null}
        </nav>

        {section ? (
          <section className={styles.section} aria-labelledby="builder-section-title">
            <div className={styles.sectionHead}>
              <h2 id="builder-section-title" className={styles.sectionTitle}>
                {section.title}
              </h2>
              <span className={styles.saved}>{`${section.questions.length} ${section.questions.length === 1 ? 'question' : 'questions'}`}</span>
              {sectionMenu(section.id)}
            </div>
            {section.questions.length === 0 ? <p className={styles.emptySection}>No questions in this section yet.</p> : null}
            <ol className={styles.questions}>
              {section.questions.map((q, i) => (
                <li
                  key={q.id}
                  className={styles.question}
                  data-follow-up={q.showIf ? '' : undefined}
                  data-dragging={dragId === q.id ? '' : undefined}
                  data-drop-target={dropId === q.id && dragId !== q.id ? '' : undefined}
                  data-testid="builder-question"
                  data-question-id={q.id}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setDropId(q.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId && dragId !== q.id) change({ doc: placeQuestion(doc, dragId, i) });
                    setDragId(null);
                    setDropId(null);
                  }}
                >
                  <span
                    className={styles.drag}
                    draggable
                    aria-hidden="true"
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      setDragId(q.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropId(null);
                    }}
                    style={{ paddingTop: 2 }}
                  >
                    <DragIcon />
                  </span>
                  <button type="button" className={styles.questionOpen} onClick={() => setEditing({ sectionId: section.id, question: q, isNew: false })}>
                    <span className={styles.questionTitle}>{q.title}</span>
                    <QuestionTags doc={doc} q={q} />
                    <AnswerChips q={q} compact={phone} />
                  </button>
                  <span className={styles.questionActions}>
                    {full ? null : (
                      <button
                        type="button"
                        className={`${styles.iconButton} ${styles.copyButton}`}
                        aria-label={`Duplicate ${q.title}`}
                        onClick={() => change({ doc: duplicateQuestion(doc, q.id).doc })}
                      >
                        <CopyIcon />
                      </button>
                    )}
                    {questionMenu(q, i, section.questions.length)}
                  </span>
                </li>
              ))}
            </ol>
            {full ? null : (
              <button type="button" className={styles.addQuestion} onClick={() => startQuestion(section.id)}>
                {`+ Question in ${sectionShort(section)}`}
              </button>
            )}
          </section>
        ) : null}
      </div>

      {undo.announcer}
      {phone ? null : undo.toast}
      {phone ? (
        <PhoneActionBar notice={undo.toast}>
          <div className={styles.phoneBar}>
            <Button variant="create" size="compact" onClick={() => startQuestion()} data-undo-fallback="" disabledReason={full ? `Up to ${FORM_MAX_QUESTIONS} questions` : undefined} phSafe>
              + Question
            </Button>
          </div>
        </PhoneActionBar>
      ) : null}

      {editing ? (
        <QuestionDialog
          doc={doc}
          sectionTitle={doc.sections.find((s) => s.id === editing.sectionId)?.title ?? ''}
          question={editing.question}
          isNew={editing.isNew}
          onClose={() => setEditing(null)}
          onSave={(q) => change({ doc: editing.isNew ? addQuestion(doc, editing.sectionId, q) : updateQuestion(doc, q) })}
        />
      ) : null}
      {previewing ? <FormPreview name={name} doc={doc} onClose={() => setPreviewing(false)} /> : null}
      {asking?.kind === 'section' ? (
        <SectionNameDialog
          initial={asking.mode === 'rename' ? (doc.sections.find((s) => s.id === asking.sectionId)?.title ?? '') : ''}
          initialHelp={asking.mode === 'rename' ? (doc.sections.find((s) => s.id === asking.sectionId)?.help ?? '') : ''}
          mode={asking.mode}
          onClose={() => setAsking(null)}
          onSave={(title, help) => {
            if (asking.mode === 'add') {
              const r = addFormSection(doc, title);
              change({ doc: withSectionHelp(r.doc, r.id, help) });
              setSectionId(r.id);
            } else if (asking.sectionId) {
              change({ doc: withSectionHelp(renameFormSection(doc, asking.sectionId, title), asking.sectionId, help) });
            }
          }}
        />
      ) : null}
      {asking?.kind === 'deleteFormSection' ? (
        <ConfirmDialog
          title={`Delete ${doc.sections.find((s) => s.id === asking.sectionId)?.title ?? 'section'}?`}
          text="Its questions go too. Forms you already sent keep theirs."
          action="Delete section"
          onClose={() => setAsking(null)}
          onConfirm={() => {
            const next = deleteFormSection(doc, asking.sectionId);
            change({ doc: next });
            setSectionId(next.sections[0]?.id ?? '');
            return Promise.resolve(null);
          }}
        />
      ) : null}
      {asking?.kind === 'deleteForm' ? (
        <ConfirmDialog
          title={`Delete ${name}?`}
          text="Forms you already sent stay on your clients' pages with their answers."
          action="Delete form"
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            if (timer.current) clearTimeout(timer.current);
            dirty.current = false;
            const r = await deleteForm(id);
            if (!r.ok) return r.code;
            // Leave once the pop-up has closed (closing steps back in history, which would undo an earlier push).
            setDeleted(true);
            return null;
          }}
        />
      ) : null}
    </div>
  );
}

/** New / Rename section: its name and an optional help line under the title on the client's screen. */
export function SectionNameDialog({
  initial,
  initialHelp = '',
  mode,
  onSave,
  onClose,
}: {
  initial: string;
  initialHelp?: string | undefined;
  mode: 'add' | 'rename';
  onSave: (title: string, help: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [title, setTitle] = useState(initial);
  const [help, setHelp] = useState(initialHelp);
  const [touched, setTouched] = useState(false);
  const empty = title.trim() === '';
  const save = async () => {
    setTouched(true);
    if (empty) return;
    await ref.current?.close();
    onSave(title.trim(), help);
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="form-section-name"
      title={mode === 'add' ? 'New section' : 'Rename section'}
      titleSafe
      onClose={onClose}
      dirty={title !== initial || help !== initialHelp}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} phSafe>
            {mode === 'add' ? 'Add section' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        className={styles.editor}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className={styles.field}>
          <label htmlFor="form-section-title" className={styles.label}>
            Section name
          </label>
          <input
            id="form-section-title"
            className={styles.input}
            value={title}
            maxLength={80}
            placeholder="e.g. Nutrition"
            aria-invalid={touched && empty ? true : undefined}
            onChange={(e) => setTitle(e.target.value)}
          />
          {touched && empty ? <ErrorText code="field_required" /> : null}
        </div>
        <div className={styles.field}>
          <div className={styles.fieldHead}>
            <label htmlFor="form-section-help" className={styles.label}>
              Help line <span className={styles.labelNote}>(optional)</span>
            </label>
            <span className={styles.count} data-count="">{`${help.length}/${FORM_SECTION_HELP_MAX}`}</span>
          </div>
          <textarea
            id="form-section-help"
            className={`${styles.input} ${styles.helpInput}`}
            rows={2}
            value={help}
            maxLength={FORM_SECTION_HELP_MAX}
            placeholder="Shown under the section title."
            onChange={(e) => setHelp(e.target.value)}
          />
        </div>
      </form>
    </AdaptiveDialog>
  );
}

function ConfirmDialog({
  title,
  text,
  action,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  action: string;
  /** Returns an error code to show, or nothing when done. */
  onConfirm: () => Promise<ErrorCode | null | void>;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="form-confirm"
      title={title}
      role="alertdialog"
      describedBy="form-confirm-text"
      onClose={onClose}
      busy={pending}
      stackFooterOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button
            variant="danger"
            pending={pending}
            onClick={() => {
              setPending(true);
              void onConfirm()
                .then(async (code) => {
                  if (code) {
                    setError(code);
                    setPending(false);
                  } else {
                    setPending(false);
                    await ref.current?.close();
                  }
                })
                .catch((e: unknown) => {
                  setError(failureCode(e, 'form_delete_failed'));
                  setPending(false);
                });
            }}
            phSafe
          >
            {action}
          </Button>
        </>
      }
    >
      <p id="form-confirm-text" style={{ margin: 0 }}>
        {text}
      </p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

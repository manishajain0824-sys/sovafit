'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { filledStatus, formMinutes, formOutline, localDateOf, formatPlainDay, questionCount, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, Chip, ErrorText, ListRow, PageHeader, RowList, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { CheckIcon, FormIcon, CopyIcon } from '@/components/forms/form-icons';
import { AddToClientDialog } from '@/components/forms/add-to-client-dialog';
import { initialsOf, type PickClient } from '@/components/forms/client-pick';
import { FillInDialog } from '@/components/forms/fill-in-dialog';
import { FormPreview } from '@/components/forms/form-preview';
import { SendFormDialog } from '@/components/forms/send-form-dialog';
import { UndoToast } from '@/components/forms/undo-toast';
import { usePendingDiscardId } from '@/lib/pending-discard';
import styles from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import type { FilledForm, FormTemplate } from '@/lib/forms';
import { useMediaQuery } from '@/lib/use-media-query';
import { cancelForm } from '../../clients/[clientId]/forms-actions';
import { createForm, deleteForm } from './actions';
import { deleteFilledForm, undoAddFormToClient } from './filled/actions';
import { pinForm, unpinForm } from './pin-actions';

const PHONE = '(max-width: 599.98px)';
const DESKTOP = '(min-width: 1200px)';

/** "4 sections · 33 questions · edited Thu 19 Nov" (the ready-made one), else just the outline. */
function rowMeta(t: FormTemplate): string {
  if (!t.doc) return "Can't open this form";
  return t.readyMade ? `${formOutline(t.doc)} · edited ${formatPlainDay(localDateOf(t.updatedAt))}` : formOutline(t.doc);
}

/**
 * Assessments › Forms (board QN1): the list with search, a row's ⋯ (Edit, Preview, Duplicate, Delete…), Send on iPad, and
 * on desktop the open form's outline beside the list (Edit, Duplicate, Send to a client), like Corrective › Templates.
 * A row opens the builder on iPhone and iPad.
 */
export function FormsView({
  templates,
  filled: allFilled,
  clients,
  pins = [],
  tabs,
}: {
  templates: FormTemplate[];
  filled: FilledForm[];
  clients: PickClient[];
  /** The forms this coach pinned to his Home (2026-11-28). */
  pins?: string[];
  tabs: ReactNode;
}) {
  const router = useRouter();
  // A form just discarded (✕ › Discard form) is gone from the list while its Undo toast shows.
  const discarding = usePendingDiscardId();
  const filled = useMemo(() => (discarding ? allFilled.filter((f) => f.id !== discarding) : allFilled), [allFilled, discarding]);
  // Templates or Filled (QN10), kept in the address so Back and a reload keep it.
  const view = useSearchParams().get('view') === 'filled' ? 'filled' : 'templates';
  const setView = (v: 'templates' | 'filled') => router.replace(v === 'filled' ? '/assessments/forms?view=filled' : '/assessments/forms', { scroll: false });
  const [filling, setFilling] = useState<string | null>(null);
  const [adding, setAdding] = useState<FilledForm | null>(null);
  const phone = useMediaQuery(PHONE);
  const desktop = useMediaQuery(DESKTOP);
  const tablet = !phone && !desktop;
  const { query, setQuery } = useSearchQuery({ urlParam: 'q' });
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FormTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  const shown = useMemo(() => (query.trim() ? smartFilter(templates, query, (t) => t.name) : templates), [templates, query]);
  const shownFilled = useMemo(() => (query.trim() ? smartFilter(filled, query, (f) => `${f.personName ?? ''} ${f.name}`) : filled), [filled, query]);
  const open = desktop && view === 'templates' ? (templates.find((t) => t.id === selected) ?? shown[0] ?? null) : null;
  const sendable = templates.filter((t) => t.doc).map((t) => ({ id: t.id, name: t.name, outline: t.doc ? `${formOutline(t.doc)} · about ${formMinutes(t.doc)} min` : null }));

  const create = async (copyOf?: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await createForm(copyOf);
      if (!r.ok) return setError(r.code);
      router.push(`/assessments/forms/${r.id}`);
    } catch (e) {
      setError(failureCode(e, 'form_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  /** Pin to Home / Unpin from Home (2026-11-28), with Undo (an unpinned form goes back to its old place). */
  const togglePin = async (t: FormTemplate, pin: boolean, opts: { undo?: boolean; at?: number } = {}) => {
    setError(null);
    const was = pins.indexOf(t.id);
    try {
      const r = pin ? await pinForm(t.id, opts.at) : await unpinForm(t.id);
      if (!r.ok) return setError(r.code);
      router.refresh();
      if (opts.undo === false) return setToast(null);
      setToast({
        text: pin ? 'Pinned to Home' : 'Unpinned from Home',
        undo: () => {
          setToast(null);
          void togglePin(t, !pin, { undo: false, ...(pin ? {} : { at: Math.max(0, was) }) });
        },
      });
    } catch (e) {
      setError(failureCode(e, 'form_pin_failed'));
    }
  };

  const menu = (t: FormTemplate) => (
    <MoreMenu
      label={`More for ${t.name}`}
      items={[
        { label: 'Edit', onSelect: () => router.push(`/assessments/forms/${t.id}`) },
        { label: 'Preview', onSelect: () => setPreviewing(t.id), disabled: !t.doc },
        { label: 'Fill in myself', onSelect: () => setFilling(t.id), disabled: !t.doc },
        pins.includes(t.id)
          ? { label: 'Unpin from Home', onSelect: () => void togglePin(t, false) }
          : { label: 'Pin to Home', onSelect: () => void togglePin(t, true) },
        { label: 'Duplicate', onSelect: () => void create(t.id) },
        { label: 'Delete…', onSelect: () => setDeleting(t), danger: true },
      ]}
    />
  );

  const list =
    templates.length === 0 ? (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>No forms yet</p>
        <p className={styles.caption}>Make a questionnaire once and send it to any client.</p>
      </div>
    ) : shown.length === 0 ? (
      <SearchEmpty things="forms" query={query} onClear={() => setQuery('')} />
    ) : (
      <RowList aria-label="Forms">
        {shown.map((t) => (
          <ListRow
            key={t.id}
            leading={
              <span className={styles.rowIcon}>
                <FormIcon size={20} />
              </span>
            }
            title={
              <span className={styles.rowTitle}>
                <span>{t.name}</span>
                {t.readyMade ? (
                  <Chip tone="info" phSafe>
                    Ready-made
                  </Chip>
                ) : null}
              </span>
            }
            meta={<span data-ph-safe="">{rowMeta(t)}</span>}
            current={desktop && open?.id === t.id}
            onOpen={() => (desktop ? setSelected(t.id) : router.push(`/assessments/forms/${t.id}`))}
            action={
              tablet && t.doc ? (
                <Button variant="quiet" size="compact" onClick={() => setSending(t.id)} aria-label={`Send ${t.name}`}>
                  Send
                </Button>
              ) : undefined
            }
            more={menu(t)}
            itemProps={{ 'data-testid': 'form-row' }}
          />
        ))}
      </RowList>
    );

  const filledList =
    filled.length === 0 ? (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>Nothing filled in yet</p>
        <p className={styles.caption}>Filling a form in with someone who isn&apos;t a client yet? Pick Fill in myself from a form&apos;s ⋯ menu. It waits here until you add it to their profile.</p>
      </div>
    ) : shownFilled.length === 0 ? (
      <SearchEmpty things="forms" query={query} onClear={() => setQuery('')} />
    ) : (
      <RowList aria-label="Filled forms">
        {shownFilled.map((f) => (
          <ListRow
            key={f.id}
            href={`/assessments/forms/filled/${f.id}`}
            leading={
              <span className={styles.pickAvatar} aria-hidden="true">
                {initialsOf(...((f.personName ?? '?').split(' ') as [string, string]))}
              </span>
            }
            title={f.personName ?? 'Someone'}
            meta={<span suppressHydrationWarning>{`${f.name} · ${formatPlainDay(localDateOf(f.createdAt))}`}</span>}
            end={
              <span className={f.status === 'submitted' ? styles.ifTag : styles.flagCount}>
                {f.status === 'submitted' ? <CheckIcon size={12} /> : null}
                {filledStatus(f.status, f.progress, f.sections)}
              </span>
            }
            more={
              <MoreMenu
                label={`More for ${f.personName ?? 'this form'}`}
                items={[
                  { label: 'Open', onSelect: () => router.push(`/assessments/forms/filled/${f.id}`) },
                  { label: 'Add to client…', onSelect: () => setAdding(f) },
                  {
                    label: 'Delete…',
                    danger: true,
                    onSelect: () =>
                      void deleteFilledForm(f.id).then((r) => {
                        if (r.ok) router.refresh();
                        else setError(r.code);
                      }),
                  },
                ]}
              />
            }
            itemProps={{ 'data-testid': 'filled-row' }}
          />
        ))}
      </RowList>
    );

  const previewTemplate = templates.find((t) => t.id === previewing);
  return (
    <div className={styles.page}>
      <PageHeader
        title="Assessments"
        action={
          <>
            {/* iPhone and iPad: the bell, as on the other Assessments tabs (desktop has it in the menu). */}
            <NotificationBell placement="phone" />
            <Button variant="create" size={phone ? 'compact' : 'regular'} onClick={() => void create()} pending={busy} aria-label="New form" phSafe>
              {phone ? '+ New' : '+ New form'}
            </Button>
          </>
        }
      />
      {tabs}
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.layout} data-has-preview={open ? '' : undefined}>
        <div className={styles.listPane}>
          <div className={styles.viewChips} role="group" aria-label="Show">
            <button type="button" className={styles.viewChip} aria-pressed={view === 'templates'} onClick={() => setView('templates')}>
              {`Templates · ${templates.length}`}
            </button>
            <button type="button" className={styles.viewChip} aria-pressed={view === 'filled'} onClick={() => setView('filled')}>
              {`Filled · ${filled.length}`}
            </button>
          </div>
          {view === 'templates' ? <p className={styles.intro}>Questionnaires you send to clients.</p> : <p className={styles.intro}>Filled in by you, for people not on a client page yet.</p>}
          <SearchBox value={query} onChange={setQuery} label="Search forms" placeholder="Search forms" />
          {view === 'templates' ? list : filledList}
        </div>
        {open ? (
          <section className={styles.previewPane} aria-labelledby="form-preview-title">
            <div className={styles.previewHead}>
              <div>
                <h2 id="form-preview-title" className={styles.previewTitle}>
                  {open.name}
                </h2>
                {open.doc ? (
                  <p className={styles.caption} data-ph-safe="">
                    {`${questionCount(open.doc)} questions · about ${formMinutes(open.doc)} min for the client`}
                  </p>
                ) : null}
              </div>
              {open.readyMade ? (
                <Chip tone="info" phSafe>
                  Ready-made
                </Chip>
              ) : null}
            </div>
            <div className={styles.actions}>
              <Button variant="secondary" size="compact" onClick={() => router.push(`/assessments/forms/${open.id}`)} phSafe>
                Edit
              </Button>
              <Button variant="secondary" size="compact" onClick={() => void create(open.id)} phSafe>
                <CopyIcon size={15} /> Duplicate
              </Button>
              {open.doc ? (
                <Button variant="primary" size="compact" onClick={() => setSending(open.id)} phSafe>
                  Send to a client
                </Button>
              ) : null}
            </div>
            {open.doc ? (
              <ol className={styles.sections} aria-label="Sections">
                {open.doc.sections.map((s, i) => (
                  <li key={s.id} className={styles.sectionItem}>
                    <span className={styles.sectionNumber} aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className={styles.sectionText}>
                      <span className={styles.sectionName}>{s.title}</span>
                      <span className={styles.caption}>
                        {s.questions
                          .slice(0, 3)
                          .map((q) => q.short ?? q.title)
                          .join(' · ')}
                        {s.questions.length > 3 ? ` · +${s.questions.length - 3}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.caption}>This form was saved by a newer version. Reload the page.</p>
            )}
          </section>
        ) : null}
      </div>

      {sending ? (
        <SendFormDialog
          forms={sendable}
          clients={clients}
          initialFormId={sending}
          onClose={() => setSending(null)}
          onSent={(id, c) =>
            setToast({
              text: `Sent to ${c.firstName}`,
              undo: () => {
                setToast(null);
                void cancelForm(id).then(() => router.refresh());
              },
            })
          }
        />
      ) : null}
      {previewTemplate?.doc ? (
        <FormPreview
          name={previewTemplate.name}
          doc={previewTemplate.doc}
          onClose={() => setPreviewing(null)}
          onFillIn={() => {
            setPreviewing(null);
            setFilling(previewTemplate.id);
          }}
        />
      ) : null}
      {filling ? <FillInDialog forms={sendable} formId={filling} clients={clients} onClose={() => setFilling(null)} /> : null}
      {adding ? (
        <AddToClientDialog
          formId={adding.id}
          subtitle={`${adding.name} · ${formatPlainDay(localDateOf(adding.createdAt))}`}
          clients={clients}
          onClose={() => setAdding(null)}
          onAdded={(c) => {
            const id = adding.id;
            router.refresh();
            setToast({
              text: `Added to ${`${c.firstName} ${c.lastName}`.trim()}`,
              undo: () => {
                setToast(null);
                void undoAddFormToClient(id).then(() => router.refresh());
              },
            });
          }}
        />
      ) : null}
      {deleting ? (
        <DeleteFormDialog
          template={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setSelected(null);
            router.refresh();
          }}
        />
      ) : null}
      {toast ? <UndoToast text={toast.text} onUndo={toast.undo} onDone={() => setToast(null)} /> : null}
    </div>
  );
}

function DeleteFormDialog({ template, onClose, onDeleted }: { template: FormTemplate; onClose: () => void; onDeleted: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const remove = async () => {
    setPending(true);
    setError(null);
    try {
      const r = await deleteForm(template.id);
      if (!r.ok) {
        setError(r.code);
        setPending(false);
        return;
      }
      onDeleted();
    } catch (e) {
      setError(failureCode(e, 'form_delete_failed'));
      setPending(false);
    }
  };
  return (
    <AdaptiveDialog
      historyId="delete-form"
      title={`Delete ${template.name}?`}
      role="alertdialog"
      describedBy="delete-form-text"
      onClose={onClose}
      busy={pending}
      stackFooterOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void remove()} pending={pending} phSafe>
            Delete form
          </Button>
        </>
      }
    >
      <p id="delete-form-text" className={styles.caption}>
        Forms you already sent stay on your clients&apos; pages with their answers.
      </p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

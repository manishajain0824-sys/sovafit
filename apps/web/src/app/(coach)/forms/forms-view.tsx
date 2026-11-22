'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { formMinutes, formOutline, localDateOf, formatPlainDay, questionCount, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, Chip, ErrorText, ListRow, PageHeader, RowList, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { FormIcon, CopyIcon } from '@/components/forms/form-icons';
import { FormPreview } from '@/components/forms/form-preview';
import { SendFormDialog, type SendClient } from '@/components/forms/send-form-dialog';
import { UndoToast } from '@/components/forms/undo-toast';
import styles from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import type { FormTemplate } from '@/lib/forms';
import { useMediaQuery } from '@/lib/use-media-query';
import { cancelForm } from '../clients/[clientId]/forms-actions';
import { createForm, deleteForm } from './actions';

const PHONE = '(max-width: 599.98px)';
const DESKTOP = '(min-width: 1200px)';

/** "4 sections · 33 questions · edited Thu 19 Nov" (the ready-made one), else just the outline. */
function rowMeta(t: FormTemplate): string {
  if (!t.doc) return "Can't open this form";
  return t.readyMade ? `${formOutline(t.doc)} · edited ${formatPlainDay(localDateOf(t.updatedAt))}` : formOutline(t.doc);
}

/**
 * Library › Forms (board QN1): the list with search, a row's ⋯ (Edit, Preview, Duplicate, Delete…), Send on iPad, and
 * on desktop the open form's outline beside the list (Edit, Duplicate, Send to a client), like Corrective › Templates.
 * A row opens the builder on iPhone and iPad.
 */
export function FormsView({ templates, clients, tabs }: { templates: FormTemplate[]; clients: SendClient[]; tabs: ReactNode }) {
  const router = useRouter();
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
  const open = desktop ? (templates.find((t) => t.id === selected) ?? shown[0] ?? null) : null;
  const sendable = templates.filter((t) => t.doc).map((t) => ({ id: t.id, name: t.name, outline: t.doc ? `${formOutline(t.doc)} · about ${formMinutes(t.doc)} min` : null }));

  const create = async (copyOf?: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await createForm(copyOf);
      if (!r.ok) return setError(r.code);
      router.push(`/forms/${r.id}`);
    } catch (e) {
      setError(failureCode(e, 'form_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const menu = (t: FormTemplate) => (
    <MoreMenu
      label={`More for ${t.name}`}
      items={[
        { label: 'Edit', onSelect: () => router.push(`/forms/${t.id}`) },
        { label: 'Preview', onSelect: () => setPreviewing(t.id), disabled: !t.doc },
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
                  <Chip tone="blue" phSafe>
                    Ready-made
                  </Chip>
                ) : null}
              </span>
            }
            meta={<span data-ph-safe="">{rowMeta(t)}</span>}
            current={desktop && open?.id === t.id}
            onOpen={() => (desktop ? setSelected(t.id) : router.push(`/forms/${t.id}`))}
            openLabel={desktop ? `Show ${t.name}` : `Edit ${t.name}`}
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

  const previewTemplate = templates.find((t) => t.id === previewing);
  return (
    <div className={styles.page}>
      <PageHeader
        title="Library"
        action={
          <Button variant="create" size={phone ? 'compact' : 'regular'} onClick={() => void create()} pending={busy} aria-label="New form" phSafe>
            {phone ? '+ New' : '+ New form'}
          </Button>
        }
      />
      {tabs}
      {error ? <ErrorText code={error} /> : null}
      <div className={styles.layout} data-has-preview={open ? '' : undefined}>
        <div className={styles.listPane}>
          <p className={styles.intro}>Questionnaires you send to clients.</p>
          <SearchBox value={query} onChange={setQuery} label="Search forms" placeholder="Search forms" />
          {list}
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
                <Chip tone="blue" phSafe>
                  Ready-made
                </Chip>
              ) : null}
            </div>
            <div className={styles.actions}>
              <Button variant="secondary" size="compact" onClick={() => router.push(`/forms/${open.id}`)} phSafe>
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
      {previewTemplate?.doc ? <FormPreview name={previewTemplate.name} doc={previewTemplate.doc} onClose={() => setPreviewing(null)} /> : null}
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

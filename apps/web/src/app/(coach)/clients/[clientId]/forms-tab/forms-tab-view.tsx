'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  formatPlainDay,
  formatRelativeInstantDay,
  formatTimeOfDay,
  localDateOf,
  type ErrorCode,
} from '@caltracker/shared';
import { Button, ErrorText, ListRow, RowList } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { FlagIcon, FormIcon, LinkIcon, LockIcon, SendIcon } from '@/components/forms/form-icons';
import { SendFormDialog, type SendableForm } from '@/components/forms/send-form-dialog';
import { UndoToast } from '@/components/forms/undo-toast';
import { usePendingDiscardId } from '@/lib/pending-discard';
import { AnswerList } from '@/components/forms/answer-list';
import { FillInDialog } from '@/components/forms/fill-in-dialog';
import { addFormToClient, detachFilledForm, undoAddFormToClient } from '../../../assessments/forms/filled/actions';
import shared from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import type { ClientFormDetail, ClientFormSummary } from '@/lib/forms';
import { useMediaQuery } from '@/lib/use-media-query';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';
import { useClientPageRefresh } from '@/lib/client-page-refresh';
import { navigate } from '@/lib/client-shell-nav';
import { CheckinCard, type CheckinData } from './checkin-card';
import { cancelForm, markFormReviewed, remindForm, sendFormAgain } from '../forms-actions';
import styles from './forms-tab.module.css';

type Client = { id: string; firstName: string; lastName: string };

/** The official PAR-Q+ (board QN5 "Coming"): linked until we have permission to include it. */
const PARQ_URL = 'https://eparmedx.com/';

const sentLine = (f: ClientFormSummary) => {
  const day = formatRelativeInstantDay(f.createdAt, new Date());
  return `Sent ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day}, ${formatTimeOfDay(f.createdAt)}`;
};
const statusText = (f: ClientFormSummary) => (f.status === 'sent' ? 'Not started' : `${f.progress} of ${f.sections} sections`);

/**
 * The client's Forms tab (boards QN5, QN8): Send form; forms waiting for the client (Not started / 2 of 4 sections,
 * Remind, ⋯ Cancel…); submitted forms newest first with their flag counts; PAR-Q+ "Coming". Opening a submitted form
 * shows its answers, read-only, beside the list on desktop and on its own page on iPad and iPhone.
 */
export function FormsTabView({
  client,
  forms: allForms,
  templates,
  detail,
  checkin,
  readOnly,
}: {
  client: Client;
  forms: ClientFormSummary[];
  templates: SendableForm[];
  detail: ClientFormDetail | null;
  checkin: CheckinData;
  readOnly: boolean;
}) {
  const router = useRouter();
  // After a save: the latest forms (re-read in the browser on the client page's shell, else a server refresh).
  const refresh = useClientPageRefresh();
  // A form just discarded (✕ › Discard form) is gone from the tab while its Undo toast shows.
  const discarding = usePendingDiscardId();
  const forms = discarding ? allForms.filter((f) => f.id !== discarding) : allForms;
  const desktop = useMediaQuery('(min-width: 1200px)');
  const phone = useMediaQuery('(max-width: 599.98px)');
  const [sending, setSending] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const params = useSearchParams();
  // Just added from Assessments › Forms › Filled (QN10): the page opens with "Added to Vera Kim · Undo".
  const [toast, setToast] = useState<{ text: string; undo?: () => void; undoAdd?: string } | null>(() =>
    params.get('added') === '1' && detail?.filledBy === 'coach' ? { text: `Added to ${`${client.firstName} ${client.lastName}`.trim()}`, undoAdd: detail.id } : null,
  );
  const undoAdd = (id: string) => {
    setToast(null);
    void undoAddFormToClient(id).then((r) => {
      if (r.ok) router.push('/assessments/forms?view=filled');
      else setError(r.code);
    });
  };
  const [busy, setBusy] = useState<string | null>(null);
  // Detach (review fix): a form the coach filled in for the wrong person goes back to Filled, with Undo.
  const detach = (f: ClientFormSummary) =>
    void act(f.id, () => detachFilledForm(f.id), () =>
      setToast({
        text: 'Moved back to Filled',
        undo: () => {
          setToast(null);
          void act(f.id, () => addFormToClient(f.id, client.id));
        },
      }),
    );
  const detachMenu = (f: ClientFormSummary) =>
    readOnly || f.filledBy !== 'coach' ? undefined : (
      <MoreMenu label={`More for ${f.name}`} items={[{ label: 'Move back to Filled', onSelect: () => detach(f) }]} />
    );
  const base = `/clients/${client.id}/forms`;
  useSheetOnLoad(
    useCallback(
      (id: string) => {
        if (id !== 'send-form' || readOnly) return false;
        setSending(true);
        return true;
      },
      [readOnly],
    ),
  );

  // Beside the answers (desktop) the list is narrow: waiting rows keep only their status line.
  const narrow = desktop && detail !== null;
  const waiting = forms.filter((f) => f.status !== 'submitted' && f.filledBy === 'client');
  // Forms the coach is filling in himself for this client (QN9).
  const filling_ = forms.filter((f) => f.status !== 'submitted' && f.filledBy === 'coach');
  const added = params.get('added') === '1' && detail?.filledBy === 'coach' ? detail : null;
  useEffect(() => {
    // Take ?added off the address so a reload doesn't offer Undo again.
    if (added) navigate(router, `${base}/${added.id}`, { replace: true, scroll: false });
  }, [added, base, router]);
  const done = forms.filter((f) => f.status === 'submitted').sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));

  const act = async (id: string, fn: () => Promise<{ ok: true } | { ok: false; code: ErrorCode }>, after?: () => void) => {
    setBusy(id);
    setError(null);
    try {
      const r = await fn();
      if (!r.ok) setError(r.code);
      else {
        after?.();
        refresh();
      }
    } catch (e) {
      setError(failureCode(e, 'form_send_failed'));
    } finally {
      setBusy(null);
    }
  };

  const list = (
    <div className={styles.list}>
      <div className={shared.previewHead}>
        <h2 className={styles.heading}>Forms</h2>
        {readOnly ? null : (
          <span className={styles.headButtons}>
            <Button variant="secondary" size={phone ? 'compact' : 'regular'} onClick={() => setFilling(true)} phSafe>
              Fill in myself
            </Button>
            <Button variant="primary" size={phone ? 'compact' : 'regular'} onClick={() => setSending(true)} phSafe>
              <SendIcon size={phone ? 14 : 16} /> Send form
            </Button>
          </span>
        )}
      </div>
      {error ? <ErrorText code={error} /> : null}
      {forms.length === 0 ? <p className={shared.caption}>No forms sent yet.</p> : null}

      {waiting.length > 0 ? (
        <section aria-labelledby="forms-waiting">
          <h3 id="forms-waiting" className={shared.kicker}>{`Waiting for ${client.firstName}`}</h3>
          <RowList aria-label={`Waiting for ${client.firstName}`}>
            {waiting.map((f) => (
              <ListRow
                key={f.id}
                leading={
                  <span className={shared.rowIcon}>
                    <FormIcon />
                  </span>
                }
                title={f.name}
                meta={<span suppressHydrationWarning>{narrow ? `${statusText(f)} · ${sentLine(f)}` : sentLine(f)}</span>}
                end={
                  narrow ? undefined : (
                    <span className={shared.status} data-ph-safe="">
                      {statusText(f)}
                    </span>
                  )
                }
                action={
                  readOnly || narrow ? undefined : (
                    <Button variant="quiet" size="compact" pending={busy === f.id} onClick={() => void act(f.id, () => remindForm(f.id), () => setToast({ text: `Reminded ${client.firstName}` }))} phSafe>
                      Remind
                    </Button>
                  )
                }
                more={
                  readOnly ? undefined : (
                    <MoreMenu
                      label={`More for ${f.name}`}
                      items={[{ label: 'Cancel…', danger: true, onSelect: () => void act(f.id, () => cancelForm(f.id), () => setToast({ text: 'Form cancelled' })) }]}
                    />
                  )
                }
                itemProps={{ 'data-testid': 'waiting-form' }}
              />
            ))}
          </RowList>
        </section>
      ) : null}

      {filling_.length > 0 ? (
        <section aria-labelledby="forms-filling">
          <h3 id="forms-filling" className={shared.kicker}>
            Filling in
          </h3>
          <RowList aria-label="Filling in">
            {filling_.map((f) => (
              <ListRow
                key={f.id}
                href={`/assessments/forms/filled/${f.id}`}
                leading={
                  <span className={shared.rowIcon}>
                    <FormIcon />
                  </span>
                }
                title={f.name}
                meta={<span suppressHydrationWarning>{`${statusText(f)} · filled by you, in person`}</span>}
                more={detachMenu(f)}
                itemProps={{ 'data-testid': 'filling-form' }}
              />
            ))}
          </RowList>
        </section>
      ) : null}

      {done.length > 0 ? (
        <section aria-labelledby="forms-done">
          <h3 id="forms-done" className={shared.kicker}>
            Submitted
          </h3>
          <RowList aria-label="Submitted forms">
            {done.map((f) => (
              <ListRow
                key={f.id}
                href={`${base}/${f.id}`}
                current={desktop && detail?.id === f.id}
                leading={
                  <span className={shared.rowIcon}>
                    <FormIcon />
                  </span>
                }
                title={f.name}
                meta={
                  <span suppressHydrationWarning>
                    {f.filledBy === 'coach'
                      ? `Filled by ${f.filledByName ?? 'you'} · in person · ${formatPlainDay(localDateOf(f.submittedAt ?? f.createdAt))}`
                      : `v${f.version} · ${formatPlainDay(localDateOf(f.submittedAt ?? f.createdAt))}`}
                  </span>
                }
                end={
                  f.flagCount > 0 ? (
                    <span className={shared.flagCount} aria-label={`${f.flagCount} to follow up`}>
                      <FlagIcon size={12} />
                      {f.flagCount}
                    </span>
                  ) : undefined
                }
                linkProps={{ replace: true }}
                more={detachMenu(f)}
                itemProps={{ 'data-testid': 'submitted-form' }}
              />
            ))}
          </RowList>
        </section>
      ) : null}

      <CheckinCard client={client} templates={templates} checkin={checkin} readOnly={readOnly} />

      <section aria-labelledby="forms-other">
        <h3 id="forms-other" className={shared.kicker}>
          Other
        </h3>
        <div className={styles.other}>
          <span className={`${shared.rowIcon} ${shared.rowIconOff}`}>
            <FormIcon />
          </span>
          <span className={styles.otherText}>
            <span className={shared.rowTitle}>
              PAR-Q+ <span className={shared.status}>Coming</span>
            </span>
            <a className={styles.otherLink} href={PARQ_URL} target="_blank" rel="noopener noreferrer">
              <LinkIcon /> Official form link for now
            </a>
          </span>
        </div>
      </section>
    </div>
  );

  const showList = desktop || !detail;
  return (
    <div className={styles.layout} data-has-detail={detail && desktop ? '' : undefined}>
      {showList ? list : null}
      {detail ? <Answers key={detail.id} detail={detail} versions={forms.filter((f) => f.lineageId === detail.lineageId && f.status === 'submitted')} base={base} client={client} readOnly={readOnly} showBack={!desktop} onSentAgain={(text) => setToast({ text })} /> : null}
      {sending ? (
        <SendFormDialog
          forms={templates}
          client={client}
          onClose={() => setSending(false)}
          onSent={(id) => {
            refresh();
            setToast({
              text: `Sent to ${client.firstName}`,
              undo: () => {
                setToast(null);
                void act(id, () => cancelForm(id));
              },
            });
          }}
        />
      ) : null}
      {filling ? (
        <FillInDialog forms={templates} client={client} onClose={() => setFilling(false)} />
      ) : null}
      {toast ? <UndoToast text={toast.text} onUndo={toast.undo ?? (toast.undoAdd ? () => undoAdd(toast.undoAdd!) : undefined)} onDone={() => setToast(null)} /> : null}
    </div>
  );
}

/** One form's answers (board QN8): locked, the version picker, flags first, then each section as question + answer. */
function Answers({
  detail,
  versions,
  base,
  client,
  readOnly,
  showBack,
  onSentAgain,
}: {
  detail: ClientFormDetail;
  versions: ClientFormSummary[];
  base: string;
  client: Client;
  readOnly: boolean;
  showBack: boolean;
  onSentAgain: (text: string) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const submitted = detail.status === 'submitted';
  useEffect(() => {
    if (submitted && detail.reviewedAt === null) void markFormReviewed(detail.id);
  }, [submitted, detail.id, detail.reviewedAt]);

  const again = async () => {
    setPending(true);
    setError(null);
    try {
      const r = await sendFormAgain(detail.id);
      if (!r.ok) setError(r.code);
      else {
        onSentAgain(`Sent to ${client.firstName} again`);
        navigate(router, base, { replace: true });
      }
    } catch (e) {
      setError(failureCode(e, 'form_send_failed'));
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={styles.answers} aria-labelledby="form-answers-title">
      {showBack ? (
        <Link href={base} replace className={styles.back}>
          ‹ Forms
        </Link>
      ) : null}
      <div className={shared.previewHead}>
        <h2 id="form-answers-title" className={styles.answersTitle}>
          {detail.name}
        </h2>
        {readOnly || !submitted || detail.filledBy === 'coach' ? null : (
          <Button variant="secondary" size="compact" pending={pending} onClick={() => void again()} phSafe>
            Send again
          </Button>
        )}
      </div>
      <div className={styles.meta}>
        {submitted ? (
          <span className={shared.status} data-ph-safe="">
            <LockIcon /> Locked
          </span>
        ) : null}
        {versions.length > 1 ? (
          <label className={styles.versionLabel}>
            <span className={shared.srOnly}>Version</span>
            <select className={styles.version} value={detail.id} onChange={(e) => navigate(router, `${base}/${e.target.value}`, { replace: true })}>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>{`Version ${v.version}`}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className={shared.status}>{`Version ${detail.version}`}</span>
        )}
        <span className={shared.caption} suppressHydrationWarning>
          {detail.filledBy === 'coach'
            ? `Filled by ${detail.filledByName ?? 'you'} · in person · ${formatPlainDay(localDateOf(detail.createdAt))}`
            : `Sent ${formatPlainDay(localDateOf(detail.createdAt))}${detail.submittedAt ? ` · submitted ${formatTimeOfDay(detail.submittedAt)}` : ''}`}
        </span>
      </div>
      {error ? <ErrorText code={error} /> : null}

      {!detail.doc ? <p className={shared.caption}>This form can&apos;t be shown. Reload the page.</p> : null}
      {!submitted ? <p className={shared.caption}>{`${client.firstName} hasn't sent it yet. Answers show here once they do.`}</p> : null}

      {detail.doc && submitted ? <AnswerList doc={detail.doc} answers={detail.answers} /> : null}
    </article>
  );
}

'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteConfirmMatches } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { useActionStatus } from '@/components/confirm-dialog';
import styles from '@/components/admin.module.css';
import { AlertBox, BillingRow, showMessage } from '@/components/billing-row';
import { FreshCodeField } from '@/components/fresh-code-field';
import { LocalTime } from '@/components/local-time';
import { libraryLine, type DeletePreview } from '@/lib/admin-coach';
import { nameOr } from '@/lib/admin-data';
import { deleteUntil, rowKey, type BillingListRow } from '@/lib/billing-list';
import { deleteCoach, loadDeletePreview } from './actions';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Owner only. "Delete coach" on a workspace's owner row, then a dialog with what goes (counts from the database) and
 * the workspace name to type exactly. Mockup: DeleteCoach.dc.html. While Razorpay may still charge the coach the window says
 * so, with the coach's rows of the billing list; the database refuses the delete whatever this window shows.
 */
export function DeleteCoachButton({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const router = useRouter();
  const report = useActionStatus();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const formId = useId();
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [billing, setBilling] = useState<BillingListRow[]>([]);
  const [checked, setChecked] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    const loaded = await loadDeletePreview(workspaceId);
    if (loaded.ok) {
      setPreview(loaded.preview);
      setBilling(loaded.billing);
    } else setError(loaded.error);
  }, [workspaceId]);

  async function open() {
    setTyped('');
    setNeedsCode(false);
    setCode('');
    setError(null);
    setChecked(null);
    setPreview(null);
    dialog.current?.showModal();
    await load();
  }

  // "Razorpay doesn't know it" lets a delete through for an hour. Then the red box comes back.
  const until = preview && !preview.blocker ? deleteUntil(billing) : null;
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => {
      setChecked(null);
      void load();
    }, Math.max(Date.parse(until) - Date.now(), 0) + 1000);
    return () => clearTimeout(timer);
  }, [until, load]);

  // After a check: the ✓ line is above the rows, on a phone often out of sight.
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (checked) showMessage(done.current);
  }, [checked, until]);

  async function onSubmit() {
    setPending(true);
    setError(null);
    const result = await deleteCoach(workspaceId, typed, needsCode ? code : undefined);
    setPending(false);
    if (!result.ok) {
      setCode('');
      if (result.needsCode) setNeedsCode(true);
      setError(result.error);
      return;
    }
    dialog.current?.close();
    report?.(result.message);
    router.refresh();
  }

  const name = preview?.workspace_name ?? workspaceName;
  const coach = nameOr(preview?.coach_name ?? '');
  const coachAccountGoes = Boolean(preview?.coach_id && preview.delete_account_ids.includes(preview.coach_id));
  const staffAccountsGo = preview ? preview.delete_account_ids.filter((id) => id !== preview.coach_id).length : 0;
  const canDelete = Boolean(preview) && !preview?.blocker && deleteConfirmMatches(typed, name);

  return (
    <>
      <button type="button" onClick={() => void open()} className={styles.dangerLink}>Delete coach</button>
      <dialog ref={dialog} aria-labelledby={titleId} className={`${styles.dialog} ${styles.dialogWide}`}>
        <div className={styles.dialogForm}>
          <h2 id={titleId} className={styles.dialogTitle}>Delete {name}?</h2>
          {preview ? (
            <>
              <div className={styles.dangerBox}>
                <b className={styles.dangerText}>This can’t be undone. It permanently deletes:</b>
                <ul className={styles.dangerList}>
                  {coachAccountGoes ? <li>{coach}’s coach account</li> : null}
                  {staffAccountsGo > 0 ? <li>{plural(staffAccountsGo, 'staff account')}</li> : null}
                  <li>{libraryLine(preview.counts)}, their custom exercises</li>
                  <li>All messages, community posts and logs in this workspace</li>
                </ul>
              </div>
              {preview.coach_id && !coachAccountGoes ? (
                <p className={styles.dialogText}>{coach} keeps their account: they also belong to another workspace.</p>
              ) : null}
              <p className={styles.dialogText}>
                <b>{plural(preview.counts.clients, 'client keeps their account', 'clients keep their accounts')}.</b>{' '}
                They get an email saying their coach closed Sovafit, and another coach can invite them later.
              </p>
              <Blocker preview={preview} />
              {until ? <p ref={done} role="status" className={styles.status}>✓ You can delete this coach until <LocalTime iso={until} kind="time" />.</p>
                : checked ? <p ref={done} role="status" className={styles.status}>✓ {checked}</p> : null}
              {billing.length > 0 ? (
                <div className={styles.attBox}>
                  {billing.map((row) => (
                    <BillingRow
                      key={rowKey(row)}
                      row={row}
                      inDelete
                      onStart={() => setChecked(null)}
                      onNoAnswer={() => void load()}
                      onDone={(message) => {
                        setChecked(message);
                        void load();
                      }}
                    />
                  ))}
                </div>
              ) : null}
            </>
          ) : error ? null : (
            <p className={styles.dialogText}>Counting what goes…</p>
          )}
          {/* Only what the delete itself needs: a row's own button and code field stay outside this form. */}
          {preview && !preview.blocker ? (
            <form id={formId} action={() => void onSubmit()} className={styles.dialogForm}>
              <label className={styles.confirmLabel}>
                <span>Type <b>{name}</b> to confirm</span>
                <input
                  className={styles.confirmInput}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              {needsCode ? <FreshCodeField value={code} onChange={setCode} /> : null}
            </form>
          ) : null}
          <p className={styles.panelNote}>This goes in the audit log.</p>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className={styles.dialogActions}>
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
            {preview?.blocker ? (
              <Button variant="secondary" disabled className={styles.attOff}>Delete coach</Button>
            ) : (
              <Button type="submit" form={formId} pending={pending} disabled={!canDelete} className={styles.dangerButton}>Delete coach</Button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}

/** Why this coach can't be deleted yet; nothing when they can. */
function Blocker({ preview }: { preview: DeletePreview }) {
  if (!preview.blocker) return null;
  if (preview.blocker_kind !== 'may_charge' && preview.blocker_kind !== 'never_approved') return <ErrorText>{preview.blocker}</ErrorText>;
  return (
    <AlertBox>
      <b>You can’t delete this coach&nbsp;yet.</b>{' '}
      {preview.blocker_kind === 'never_approved' ? 'They started to buy a plan and never finished. You can delete them once it has ended.' : (
        <>
          Razorpay may still charge this coach. Stop the payments first:
          <br />• Ask the coach to open Settings › Subscription and choose “Cancel plan” or “Stop the payments”.
          <br />• Or cancel the subscription in the Razorpay dashboard.
          <br />Then come back and delete.
        </>
      )}
    </AlertBox>
  );
}

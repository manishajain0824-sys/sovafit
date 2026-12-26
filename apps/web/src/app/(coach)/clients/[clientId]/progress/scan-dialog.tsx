'use client';

import { useId, useRef, useState } from 'react';
import { IsoDateSchema, errorMessage, scanFieldToggles, type BuiltInMetricKey, type ErrorCode } from '@caltracker/shared';
import type { IsoDate, Units } from '@caltracker/shared';
import { ReloadButton } from '@/components/reload-button';
import { AdaptiveDialog, Button, ErrorText, TextField, errorFromText, type AdaptiveDialogHandle, type FieldError } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode, isStaleDeployError } from '@/lib/action-errors';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { saveScan, saveScanFields } from './actions';
import { preparePrintout, type Printout } from './compress';
import { SCAN_PRINTOUT_UPLOAD } from './scan-printout';
import type { ScanRow } from './load';
import { inputsFor, parseScanForm, scanFields, type CustomMetric } from './scan-form';
import calendar from '@/components/calendar/calendar.module.css';
import styles from './progress.module.css';

/**
 * The scan form: a date, the InBody results-sheet measures (packages/shared scan-form, the same as the client app's
 * InBody scan form; segmental lean folded under "Segmental lean") and, while SCAN_PRINTOUT_UPLOAD is on, one printout.
 * With it off (now), the form never sends a printout change, so a saved scan keeps the printout it has. Custom measures are not part of a
 * scan (they live on Metrics); one shows here only when the scan being edited already has a value for it. `scan` is the
 * scan being edited, or null for a new one. The scan's id is made once when the form opens, so a retry after a
 * dropped connection saves the same scan instead of adding a second.
 */
export function ScanDialog({
  workspaceId,
  clientId,
  units,
  customs,
  enabledFields,
  scan,
  today,
  presetDate,
  onSaved,
  onWarning,
  onClose,
}: {
  workspaceId: string;
  clientId: string;
  units: Units;
  customs: CustomMetric[];
  /** The InBody fields the coach has on ("Fields"). */
  enabledFields: readonly BuiltInMetricKey[];
  scan: ScanRow | null;
  today: IsoDate;
  /** The date a new scan starts with (default today). */
  presetDate?: IsoDate;
  onSaved: (message: string) => void;
  onWarning: (message: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const titleId = useId();
  const formId = useId();
  const [scanId] = useState(() => scan?.id ?? crypto.randomUUID());
  const [original] = useState(() => (scan ? { values: scan.values, inputs: inputsFor(scan.values, units, customs) } : undefined));
  const [date, setDate] = useState<string>(scan?.measuredOn ?? presetDate ?? today);
  const [inputs, setInputs] = useState<Record<string, string>>(() => ({ ...original?.inputs }));
  const [printout, setPrintout] = useState<Printout | null>(null);
  const [removePrintout, setRemovePrintout] = useState(false);
  const [fileError, setFileError] = useState<ErrorCode | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<FieldError | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const startDate = scan?.measuredOn ?? presetDate ?? today;
  // Anything typed or picked that isn't saved yet: closing asks "Discard changes?" first.
  const dirty =
    date !== startDate ||
    printout !== null ||
    removePrintout ||
    Object.entries(inputs).some(([k, v]) => v.trim() !== (original?.inputs[k] ?? '').trim()) ||
    Object.entries(original?.inputs ?? {}).some(([k, v]) => (inputs[k] ?? '').trim() !== v.trim());

  const [enabled, setEnabled] = useState<readonly string[]>(enabledFields);
  // "Choose fields": its own view of this dialog, with one Back / Save fields pair (no second form underneath).
  const [choosing, setChoosing] = useState(false);
  const [draft, setDraft] = useState<Set<string>>(() => new Set(enabledFields));
  const [chooseError, setChooseError] = useState<ErrorCode | null>(null);
  const [choosePending, setChoosePending] = useState(false);
  const openChooser = () => {
    setDraft(new Set(enabled));
    setChooseError(null);
    setChoosing(true);
  };
  async function saveFields() {
    setChooseError(null);
    const picked = scanFieldToggles(enabled, units).filter((t) => draft.has(t.key)).map((t) => t.key);
    if (picked.length === 0) return setChooseError('scan_empty');
    setChoosePending(true);
    try {
      const outcome = await saveScanFields(picked);
      if (!outcome.ok) return setChooseError(outcome.code);
      setEnabled(picked);
      setChoosing(false);
    } catch (e) {
      setChooseError(failureCode(e, 'scan_fields_save_failed'));
    } finally {
      setChoosePending(false);
    }
  }
  const fields = scanFields(customs, units, new Set(Object.keys(scan?.values ?? {})), enabled);
  const segmental = fields.filter((f) => f.group === 'segmental');
  const [segmentalOpen, setSegmentalOpen] = useState(() => segmental.some((f) => scan?.values[f.key] !== undefined));
  const field = (f: (typeof fields)[number]) => (
    <TextField
      key={f.key}
      label={f.label}
      labelSafe={!f.key.startsWith('custom:')}
      type="text"
      inputMode={f.whole ? 'numeric' : 'decimal'}
      autoComplete="off"
      value={inputs[f.key] ?? ''}
      onChange={(e) => setInputs((s) => ({ ...s, [f.key]: e.target.value }))}
      {...(errors[f.key] ? { error: { ...errorFromText(errors[f.key]!, 'field_format'), safe: !f.key.startsWith('custom:') } } : {})}
    />
  );
  const parsedDate = IsoDateSchema.safeParse(date);
  const dateError = !parsedDate.success ? 'Pick a date.' : parsedDate.data > today ? "The date can't be in the future." : null;

  async function onFile(file: File | undefined) {
    setPrintout(null);
    setFileError(null);
    if (!file) return;
    try {
      setPrintout(await preparePrintout(file));
    } catch {
      setFileError('scan_printout_invalid_file');
    }
  }

  async function save() {
    if (busy.current) return;
    setFormError(null);
    const parsed = parseScanForm(inputs, fields, customs, units, original);
    setErrors(parsed.ok ? {} : parsed.errors);
    if (!parsed.ok && segmental.some((f) => parsed.errors[f.key])) setSegmentalOpen(true);
    if (!parsed.ok) {
      if (parsed.form) setFormError(errorFromText(parsed.form, 'scan_invalid'));
      return;
    }
    if (dateError || !parsedDate.success || fileError) return;

    busy.current = true;
    setPending(true);
    let uploaded: string | null = null;
    try {
      let attachment: string | null | undefined;
      if (printout) {
        uploaded = `${workspaceId}/${clientId}/${crypto.randomUUID()}.${printout.ext}`;
        const up = await createBrowserSupabase().storage.from('scan-attachments').upload(uploaded, printout.blob, { contentType: printout.contentType });
        if (up.error) {
          uploaded = null;
          setFormError({ code: 'scan_printout_upload_failed' });
          return;
        }
        attachment = uploaded;
      } else if (removePrintout) {
        attachment = null;
      }
      const outcome = await saveScan({
        id: scanId,
        clientId,
        measuredOn: parsedDate.data,
        values: parsed.values,
        ...(attachment !== undefined ? { attachmentPath: attachment } : {}),
      });
      if (outcome.ok) {
        uploaded = null; // saved: the file stays
        await dialogRef.current?.close();
        onSaved(outcome.warning ?? (scan ? 'Scan updated.' : 'Scan added.'));
        return;
      }
      uploaded = null; // the server already took the file back
      setFormError({ code: outcome.code, text: outcome.warning ? `${errorMessage(outcome.code)} ${outcome.warning}` : undefined });
      if (outcome.warning) onWarning(outcome.warning);
    } catch (e) {
      // The row may have been saved even though the answer never arrived, so the file stays: a leftover file is
      // better than a scan whose printout link is broken. Only a call that certainly never ran takes it back.
      if (!isStaleDeployError(e)) uploaded = null;
      setFormError({ code: failureCode(e, 'scan_save_offline') });
    } finally {
      // The file of a save that certainly never reached the server (a stale page) is removed here, best effort.
      if (uploaded) void createBrowserSupabase().storage.from('scan-attachments').remove([uploaded]);
      busy.current = false;
      setPending(false);
    }
  }

  const cancel = () => dialogRef.current?.requestClose();
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId={scan ? `edit-scan-${scan.id}` : 'add-scan'}
      title={choosing ? 'Choose InBody fields' : scan ? 'Edit scan' : 'Add a scan'}
      titleSafe
      onClose={onClose}
      dirty={dirty}
      discardText="The numbers you typed aren’t saved yet."
      busy={pending || choosePending}
      fullScreenOnPhone
      // Cancel and Save stay pinned under the scrolling form on every size (Save was cut off on iPad).
      footer={
        choosing ? (
          <>
            <Button variant="secondary" onClick={() => setChoosing(false)} disabled={choosePending}>Back</Button>
            <Button onClick={() => void saveFields()} pending={choosePending}>{choosePending ? 'Saving…' : 'Save fields'}</Button>
          </>
        ) : (
          <>
            {formError?.code === 'stale_deploy' ? <ReloadButton className={calendar.smallButton} /> : null}
            <Button variant="secondary" onClick={cancel} disabled={pending}>Cancel</Button>
            <Button type="submit" form={formId} pending={pending}>{pending ? 'Saving…' : 'Save scan'}</Button>
          </>
        )
      }
    >
      {choosing ? (
        <FieldChooser
          toggles={scanFieldToggles(enabled, units)}
          draft={draft}
          onToggle={(key, on) =>
            setDraft((d) => {
              const next = new Set(d);
              if (on) next.add(key);
              else next.delete(key);
              return next;
            })
          }
          error={chooseError}
        />
      ) : (
      <form
        id={formId}
        className={cx(styles.form, styles.scanForm)}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Date"
          type="date"
          max={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          {...(dateError ? { error: errorFromText(dateError, 'field_format') } : {})}
        />
        <div className={styles.chooserRow}>
          <Button variant="quiet" size="compact" onClick={openChooser}>Choose fields</Button>
        </div>
        <div className={styles.fields}>{fields.filter((f) => f.group !== 'segmental').map(field)}</div>
        {segmental.length > 0 ? (
          // Optional, folded: open when the scan already has one of these values or one of them has an error.
          <details className={styles.segmental} open={segmentalOpen} onToggle={(e) => setSegmentalOpen(e.currentTarget.open)}>
            <summary className={styles.segmentalSummary}>Segmental lean <span className={styles.optional}>optional</span></summary>
            <div className={styles.fields}>{segmental.map(field)}</div>
          </details>
        ) : null}

        {SCAN_PRINTOUT_UPLOAD ? (
          <div className={styles.fileRow}>
            <label className={styles.fileLabel} htmlFor={`${titleId}-file`}>Printout (image or PDF, up to 5 MB)</label>
            <input id={`${titleId}-file`} type="file" accept="image/*,application/pdf" onChange={(e) => void onFile(e.target.files?.[0])} />
            {fileError ? <ErrorText code={fileError} /> : null}
            {scan?.hasPrintout && !printout ? (
              <label>
                <input type="checkbox" checked={removePrintout} onChange={(e) => setRemovePrintout(e.target.checked)} /> Remove the current printout
              </label>
            ) : null}
          </div>
        ) : null}

        {formError ? <ErrorText code={formError.code}>{formError.text}</ErrorText> : null}
      </form>
      )}
    </AdaptiveDialog>
  );
}

/**
 * "Choose InBody fields": every InBody sheet field with an on/off box, for the whole workspace (this form and the
 * clients' InBody scan form in the app). A field that is off is only hidden; old scans keep their values.
 */
function FieldChooser({
  toggles,
  draft,
  onToggle,
  error,
}: {
  toggles: { key: BuiltInMetricKey; label: string }[];
  draft: ReadonlySet<string>;
  onToggle: (key: BuiltInMetricKey, on: boolean) => void;
  error: ErrorCode | null;
}) {
  return (
    <fieldset className={styles.chooser}>
      <legend className={styles.chooserLegend}>InBody fields</legend>
      <p className={styles.chooserNote}>For every client’s scan form, here and in their app. Old scans keep their values.</p>
      <div className={styles.chooserList}>
        {toggles.map((t) => (
          <label key={t.key} className={styles.chooserItem}>
            <input type="checkbox" checked={draft.has(t.key)} onChange={(e) => onToggle(t.key, e.target.checked)} />
            {t.label}
          </label>
        ))}
      </div>
      {error ? <ErrorText code={error}>{error === 'scan_empty' ? 'Keep at least one field on.' : undefined}</ErrorText> : null}
    </fieldset>
  );
}

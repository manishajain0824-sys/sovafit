'use client';

import { useMemo, useRef, useState } from 'react';
import { smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, SearchEmpty, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { addFormToClient } from '@/app/(coach)/assessments/forms/filled/actions';
import { ClientPick, type PickClient } from './client-pick';
import styles from './forms.module.css';

/** Add to a client (board QN10): search and pick; the form moves to their Forms tab and leaves the Filled list. */
export function AddToClientDialog({
  formId,
  subtitle,
  clients,
  onAdded,
  onClose,
}: {
  formId: string;
  subtitle: string;
  clients: PickClient[];
  onAdded: (client: PickClient) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const shown = useMemo(() => (query.trim() ? smartFilter(clients, query, (c) => `${c.firstName} ${c.lastName}`) : clients), [clients, query]);
  const client = clients.find((c) => c.id === picked) ?? null;
  const add = async () => {
    if (!client) return setError('assign_none_selected');
    setPending(true);
    setError(null);
    try {
      const r = await addFormToClient(formId, client.id);
      if (!r.ok) {
        setError(r.code);
        setPending(false);
        return;
      }
      await ref.current?.close();
      onAdded(client);
    } catch (e) {
      setError(failureCode(e, 'form_save_failed'));
      setPending(false);
    }
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="add-form-to-client"
      title="Add to a client"
      titleSafe
      subtitle={subtitle}
      onClose={onClose}
      busy={pending}
      noKeyboardOnTouch
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void add()} pending={pending}>
            {client ? `Add to ${`${client.firstName} ${client.lastName}`.trim()}` : 'Add to client'}
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <SearchBox value={query} onChange={setQuery} label="Search clients" placeholder="Search clients" />
        {shown.length === 0 && query.trim() ? <SearchEmpty things="clients" query={query} onClear={() => setQuery('')} /> : null}
        {clients.length === 0 ? <p className={styles.caption}>No clients yet. Invite them from Clients first.</p> : null}
        <div className={styles.pickList} role="radiogroup" aria-label="Clients">
          {shown.slice(0, 20).map((c) => (
            <ClientPick key={c.id} client={c} name="add-to-client" checked={picked === c.id} onPick={() => setPicked(c.id)} />
          ))}
        </div>
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}

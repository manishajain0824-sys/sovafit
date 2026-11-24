'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { errorMessage, formatPlainDayMonthInYear, localDateOf, personNameKey, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, SearchEmpty, type AdaptiveDialogHandle, type ButtonSize } from '@/components/ui';
import { ClientPick } from '@/components/forms/client-pick';
import { UndoToast } from '@/components/forms/undo-toast';
import pick from '@/components/forms/forms.module.css';
import { failureCode } from '@/lib/action-errors';
import { useLocalToday } from '@/lib/local-today';
import { addInPersonToClient, undoAddInPersonToClient, type AddedItem } from '../actions';
import type { AddClientChoice } from './load';
import styles from '../assessments.module.css';

export type InPersonItems = {
  name: string;
  assessments: { id: string; assessedOn: string; status: 'draft' | 'done' }[];
  forms: { id: string; name: string; createdAt: string }[];
};

const fullName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim();

/**
 * "Add to client" (AS5) and its pop-up: pick the client (smart search; one with the same name is picked already),
 * then what moves, every item ticked (Luca can untick one). The in-person Initial becomes theirs, marked "Done in
 * person", or goes under Past cycles when they already have an Initial; a filled form goes to their Forms tab. One
 * toast after, "Added to Vera Kim · Undo".
 */
// The "Added to Vera Kim · Undo" toast lives in the coach layout (<AddedToast />), not in the row: adding takes the
// person off In person (and a finished run's page goes to the client's), which would take a row-held toast and its
// Undo away with it.
type Added = { key: number; text: string; added: AddedItem[] };
let added: Added | null = null;
const listeners = new Set<() => void>();
function showAdded(next: Added | null) {
  added = next;
  for (const l of listeners) l();
}
const subscribeAdded = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The toast after Add to client, with Undo, on whichever coach page the coach is on (in the coach layout). */
export function AddedToast() {
  const router = useRouter();
  const toast = useSyncExternalStore(subscribeAdded, () => added, () => null);
  const [undoError, setUndoError] = useState<ErrorCode | null>(null);
  if (undoError) return <UndoToast text={errorMessage(undoError)} onDone={() => setUndoError(null)} />;
  if (!toast) return null;
  return (
    <UndoToast
      key={toast.key}
      text={toast.text}
      onUndo={() => {
        showAdded(null);
        void undoAddInPersonToClient(toast.added).then((r) => {
          if (!r.ok) setUndoError(r.code);
          router.refresh();
        });
      }}
      onDone={() => {
        if (added?.key === toast.key) showAdded(null);
      }}
    />
  );
}

export function AddToClientButton({
  person,
  clients,
  size = 'compact',
  label,
  initialOpen = false,
}: {
  person: InPersonItems;
  clients: AddClientChoice[];
  size?: ButtonSize;
  label?: string;
  initialOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <Button variant="quiet" size={size} onClick={() => setOpen(true)} aria-label={`Add to client: ${person.name}`} data-testid="add-to-client">
        {label ?? 'Add to client'}
      </Button>
      {open ? (
        <AddToClientDialog
          person={person}
          clients={clients}
          onClose={() => setOpen(false)}
          onAdded={(client, items) => {
            showAdded({ key: Date.now(), text: `Added to ${fullName(client)}`, added: items });
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

function AddToClientDialog({
  person,
  clients,
  onClose,
  onAdded,
}: {
  person: InPersonItems;
  clients: AddClientChoice[];
  onClose: () => void;
  onAdded: (client: AddClientChoice, added: AddedItem[]) => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const today = useLocalToday();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(() => clients.find((c) => personNameKey(fullName(c)) === personNameKey(person.name))?.id ?? null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const shown = useMemo(() => (query.trim() ? smartFilter(clients, query, fullName) : clients), [clients, query]);
  const client = clients.find((c) => c.id === picked) ?? null;
  const day = (iso: string) => formatPlainDayMonthInYear(iso, today);
  // Oldest first: with no Initial yet, the oldest becomes it; the rest go under Past cycles.
  const ready = person.assessments.filter((a) => a.status === 'done').sort((x, y) => x.assessedOn.localeCompare(y.assessedOn));
  const assessmentIds = ready.map((a) => a.id).filter((id) => !unticked.has(id));
  const formIds = person.forms.map((f) => f.id).filter((id) => !unticked.has(id));
  const count = assessmentIds.length + formIds.length;

  const toggle = (id: string, on: boolean) =>
    setUnticked((old) => {
      const next = new Set(old);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });

  async function add() {
    if (!client) return setError('assign_none_selected');
    if (count === 0) return;
    setPending(true);
    setError(null);
    try {
      const r = await addInPersonToClient({ clientId: client.id, assessmentIds, formIds });
      if (!r.ok) {
        setError(r.code);
        setPending(false);
        return;
      }
      await ref.current?.close();
      onAdded(client, r.added);
    } catch (e) {
      setError(failureCode(e, 'assessment_add_failed'));
      setPending(false);
    }
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="add-in-person-to-client"
      title={`Add ${person.name} to a client`}
      subtitle="Everything saved under this name moves to the client’s profile."
      onClose={onClose}
      busy={pending}
      noKeyboardOnTouch
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button onClick={() => void add()} pending={pending} disabled={!client || count === 0} disabledReason={!client ? 'Pick a client' : 'Tick something to add'} data-testid="add-to-client-confirm">
            {client ? `Add to ${fullName(client)}` : 'Add to client'}
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <SearchBox value={query} onChange={setQuery} label="Search clients" placeholder="Search clients" />
        {shown.length === 0 && query.trim() ? <SearchEmpty things="clients" query={query} onClear={() => setQuery('')} /> : null}
        {clients.length === 0 ? <p className={styles.caption}>No clients yet. Invite them from Clients first; the invite offers these too.</p> : null}
        <div className={pick.pickList} role="radiogroup" aria-label="Clients">
          {shown.slice(0, 20).map((c) => (
            <ClientPick key={c.id} client={c} name="add-in-person" checked={picked === c.id} onPick={() => setPicked(c.id)} />
          ))}
        </div>
        <fieldset className={styles.moves}>
          <legend className={styles.kicker}>What moves</legend>
          {person.assessments.map((a) => {
            const done = a.status === 'done';
            const sub = !done
              ? 'In progress: finish it before adding it'
              : client?.hasInitial
                ? 'They already have an Initial: theirs stays, this one goes under Past cycles'
                : 'Becomes their Initial, marked “Done in person”';
            return (
              <label key={a.id} className={`${styles.move} ${done ? '' : styles.moveDisabled}`}>
                <input type="checkbox" checked={done && !unticked.has(a.id)} disabled={!done} onChange={(e) => toggle(a.id, e.target.checked)} />
                <span className={styles.moveText}>
                  <span className={styles.moveName} suppressHydrationWarning>{`Initial assessment · ${day(a.assessedOn)}`}</span>
                  <span className={styles.caption}>{sub}</span>
                </span>
              </label>
            );
          })}
          {person.forms.map((f) => (
            <label key={f.id} className={styles.move}>
              <input type="checkbox" checked={!unticked.has(f.id)} onChange={(e) => toggle(f.id, e.target.checked)} />
              <span className={styles.moveText}>
                <span className={styles.moveName} suppressHydrationWarning>{`${f.name} · ${day(localDateOf(f.createdAt))}`}</span>
                <span className={styles.caption}>Goes to their Forms tab</span>
              </span>
            </label>
          ))}
        </fieldset>
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}

'use client';

import { useRef, useState } from 'react';
import {
  bulkShareClients,
  clientsLosingAccess,
  filterShareClients,
  idsToShare,
  pickedLabel,
  selectAllShown,
  shareButtonLabel,
  shareRecipesTitle,
  shareRequest,
  shareSheetButtonLabel,
  stopSeeingTitle,
  togglePicked,
  type ErrorCode,
  type LibraryItem,
  type ShareClient,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from '../nutrition.module.css';
import { shareRecipe, shareSeveral, turnAllOff, unshareMeal, unshareRecipe } from './actions';

export type ShareItem = Pick<LibraryItem, 'kind' | 'id' | 'name' | 'kcal' | 'audience' | 'sharedWith'>;

const sharedOn = (iso: string | undefined) => (iso ? `Shared ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Has it');

/**
 * The share sheet, for one recipe or for several chosen ones (`mode`). "All clients" covers new clients too and dims the
 * list. Clients who already have everything are locked ("Has it") and never picked; sharing only adds. For one recipe it
 * also holds "Who has this recipe" with Stop sharing, and turning "All clients" off (after naming who stops seeing it).
 */
export function ShareDialog({
  mode,
  items,
  clients,
  sharedAt = {},
  onShared,
  onClose,
}: {
  mode: 'one' | 'several';
  /** Exactly one item in mode "one". */
  items: ShareItem[];
  clients: ReadonlyArray<{ id: string; name: string }>;
  sharedAt?: Record<string, string>;
  onShared?: (() => void) | undefined;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [first] = useState(() => (mode === 'one' ? items[0] : undefined));
  const [sharedWith, setSharedWith] = useState<readonly string[]>(first?.sharedWith ?? []);
  const wasAll = first?.audience === 'all';
  const [all, setAll] = useState(wasAll);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [confirmStop, setConfirmStop] = useState<string | null>(null);
  const [confirmAllOff, setConfirmAllOff] = useState(false);

  const rows: ShareClient[] = first ? clients.map((c) => ({ id: c.id, name: c.name, hasIt: sharedWith.includes(c.id) })) : bulkShareClients(clients, items);
  const shown = filterShareClients(rows, query);
  const ids = idsToShare(picked, rows);
  const holders = first && !wasAll ? rows.filter((c) => c.hasIt) : [];
  const losing = first && wasAll && !all ? clientsLosingAccess(clients, sharedWith, picked) : 0;

  async function run(action: () => Promise<{ ok: true } | { ok: false; code: ErrorCode }>) {
    setPending(true);
    setError(null);
    const out = await action();
    setPending(false);
    if (!out.ok) return setError(out.code);
    onShared?.();
    await ref.current?.close();
  }

  function submit() {
    if (first && wasAll) {
      // Nothing to change: every client already has it.
      if (all) return void ref.current?.close();
      if (losing > 0) return setConfirmAllOff(true);
      return void run(() => turnAllOff(first.kind, first.id, ids));
    }
    if (first && !all && first.kind === 'recipe') return void run(() => shareRecipe(first.id, ids));
    void run(() => shareSeveral(shareRequest(items, rows, picked, all)));
  }

  async function stop(clientId: string) {
    if (!first) return;
    setPending(true);
    setError(null);
    const out = first.kind === 'recipe' ? await unshareRecipe(first.id, [clientId]) : await unshareMeal(first.id, [clientId]);
    setPending(false);
    if (!out.ok) return setError(out.code);
    setSharedWith((s) => s.filter((id) => id !== clientId));
    setConfirmStop(null);
  }

  const label = first && wasAll && !all ? (ids.length === 0 ? 'Stop sharing' : shareButtonLabel(ids.length)) : shareSheetButtonLabel(all, ids.length);
  const submitButton = (
    <Button onClick={submit} pending={pending} disabled={!all && !wasAll && ids.length === 0} disabledReason="Pick at least 1 client" phSafe data-testid="share-confirm">
      {label}
    </Button>
  );

  // Turning "All clients" off asks in the same sheet (never a second pop-up on top).
  const asking = first && confirmAllOff;

  return (
    <AdaptiveDialog
      ref={ref}
      historyId={first ? `share-recipe-${first.id}` : 'share-recipes'}
      title={asking ? stopSeeingTitle(losing, first.name) : first ? 'Share recipe' : shareRecipesTitle(items.length)}
      titleSafe={!asking}
      subtitle={
        first && !asking ? `${first.name}${first.kcal !== null ? `: ${Math.round(first.kcal)} kcal${first.kind === 'recipe' ? ' per serving' : ''}` : ''}` : undefined
      }
      onClose={onClose}
      busy={pending}
      dirty={picked.size > 0 || all !== wasAll}
      discardText="Your picks are not shared yet."
      size="medium"
      fullScreenOnPhone={mode === 'one' && !asking}
      stackFooterOnPhone={mode === 'several' || Boolean(asking)}
      footer={
        asking ? (
          <>
            <Button variant="secondary" onClick={() => setConfirmAllOff(false)} disabled={pending} phSafe>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void run(() => turnAllOff(first.kind, first.id, ids))} pending={pending} phSafe data-testid="stop-all-confirm">
              Stop sharing
            </Button>
          </>
        ) : mode === 'one' ? (
          <>
            <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
              Cancel
            </Button>
            {submitButton}
          </>
        ) : (
          submitButton
        )
      }
    >
      {asking ? (
        <p className={styles.hint}>Meals they already logged keep their numbers.</p>
      ) : (
        <>
          <label className={styles.allBox}>
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="share-all" aria-describedby="share-all-note" aria-labelledby="share-all-name" />
            <span className={styles.allText}>
              <span id="share-all-name" className={styles.pickName}>All clients</span>
              <span id="share-all-note" className={styles.hint}>New clients get it too</span>
            </span>
          </label>
          <SearchBox label="Search clients" value={query} onChange={setQuery} />
          {mode === 'one' && !all ? (
            <div className={styles.tools}>
              <span className={cx(styles.hint, styles.num)} aria-live="polite">{pickedLabel(picked.size)}</span>
              <span>
                <Button variant="quiet" size="compact" onClick={() => setPicked((p) => selectAllShown(p, shown))} phSafe>
                  Select all
                </Button>{' '}
                <Button variant="quiet" size="compact" onClick={() => setPicked(new Set())} phSafe>
                  Clear
                </Button>
              </span>
            </div>
          ) : null}
          <ul className={cx(styles.pickList, all && styles.dimmed)} aria-label="Clients">
            {shown.map((c) => (
              <li key={c.id} className={styles.pick} data-locked={c.hasIt || undefined}>
                <label>
                  <input type="checkbox" checked={picked.has(c.id)} disabled={c.hasIt || all} onChange={() => setPicked((p) => togglePicked(p, rows, c.id))} aria-describedby={c.hasIt ? `has-${c.id}` : undefined} />
                  <span className={styles.pickName}>{c.name}</span>
                </label>
                {c.hasIt ? (
                  <span id={`has-${c.id}`} className={styles.pickNote}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: '-2px', marginInlineEnd: 4 }}>
                      <rect x="5" y="11" width="14" height="9" rx="2" />
                      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                    </svg>
                    Has it<span className={styles.srOnly}>. Already has this recipe</span>
                  </span>
                ) : null}
              </li>
            ))}
            {shown.length === 0 ? <li className={styles.hint}>No clients match.</li> : null}
          </ul>
          {mode === 'one' && !all ? <p className={styles.hint}>They get a line in their bell. No push message.</p> : null}

          {holders.length > 0 ? (
            <section aria-label="Who has this recipe">
              <p className={styles.label}>Who has this recipe</p>
              <ul className={styles.pickList}>
                {holders.map((c) => (
                  <li key={c.id} className={styles.pick}>
                    <span className={cx(styles.pickName, styles.pickGrow)}>{c.name}</span>
                    <span className={styles.pickNote}>{sharedOn(sharedAt[c.id])}</span>
                    {confirmStop === c.id ? (
                      <Button variant="danger" size="compact" onClick={() => void stop(c.id)} pending={pending} phSafe>
                        Stop sharing
                      </Button>
                    ) : (
                      <Button variant="quiet" size="compact" onClick={() => setConfirmStop(c.id)} aria-label={`Stop sharing with ${c.name}`}>
                        Stop sharing
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {confirmStop ? <p className={styles.hint}>If you stop sharing, the recipe disappears for that client. Meals they already logged keep their numbers.</p> : null}
            </section>
          ) : null}
        </>
      )}
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

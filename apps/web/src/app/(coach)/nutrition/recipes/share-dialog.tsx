'use client';

import { useRef, useState } from 'react';
import {
  filterShareClients,
  idsToShare,
  pickedLabel,
  selectAllShown,
  shareButtonLabel,
  togglePicked,
  type ErrorCode,
  type ShareClient,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from '../nutrition.module.css';
import { shareRecipe, unshareRecipe } from './actions';

const sharedOn = (iso: string | undefined) => (iso ? `Shared ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Has it');

/**
 * Share recipe (mockup 2). Clients who already have the recipe are locked: dimmed, a "Has it" chip, never pickable, and
 * "Select all" skips them; the server never sends a second copy either. Under it, "Who has this recipe" with Stop sharing.
 */
export function ShareDialog({
  recipeId,
  recipeName,
  kcalPerServing,
  clients,
  sharedAt,
  onClose,
}: {
  recipeId: string;
  recipeName: string;
  kcalPerServing: number | null;
  clients: ShareClient[];
  sharedAt: Record<string, string>;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [list, setList] = useState(clients);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [confirmStop, setConfirmStop] = useState<string | null>(null);

  const shown = filterShareClients(list, query);
  const ids = idsToShare(picked, list);
  const holders = list.filter((c) => c.hasIt);

  async function share() {
    setPending(true);
    setError(null);
    const out = await shareRecipe(recipeId, ids);
    setPending(false);
    if (!out.ok) return setError(out.code);
    await ref.current?.close();
  }

  async function stop(id: string) {
    setPending(true);
    setError(null);
    const out = await unshareRecipe(recipeId, [id]);
    setPending(false);
    if (!out.ok) return setError(out.code);
    setList((l) => l.map((c) => (c.id === id ? { ...c, hasIt: false } : c)));
    setConfirmStop(null);
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId={`share-recipe-${recipeId}`}
      title="Share recipe"
      titleSafe
      subtitle={`${recipeName}${kcalPerServing !== null ? `: ${Math.round(kcalPerServing)} kcal per serving` : ''}`}
      onClose={onClose}
      busy={pending}
      dirty={picked.size > 0}
      discardText="Your picks are not shared yet."
      size="medium"
      fullScreenOnPhone
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button onClick={() => void share()} pending={pending} disabled={ids.length === 0} disabledReason="Pick at least 1 client" phSafe data-testid="share-confirm">
            {shareButtonLabel(ids.length)}
          </Button>
        </>
      }
    >
      <p className={styles.hint}>Only the clients you pick can see this recipe.</p>
      <SearchBox label="Search your clients" value={query} onChange={setQuery} />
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
      <ul className={styles.pickList} aria-label="Clients">
        {shown.map((c) => (
          <li key={c.id} className={styles.pick} data-locked={c.hasIt || undefined}>
            <label>
              <input type="checkbox" checked={picked.has(c.id)} disabled={c.hasIt} onChange={() => setPicked((p) => togglePicked(p, list, c.id))} aria-describedby={c.hasIt ? `has-${c.id}` : undefined} />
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
      <p className={styles.hint}>They get a line in their bell. No push message.</p>

      {holders.length > 0 ? (
        <section aria-label="Who has this recipe">
          <p className={styles.label}>Who has this recipe</p>
          <ul className={styles.pickList}>
            {holders.map((c) => (
              <li key={c.id} className={styles.pick}>
                <span className={styles.pickName}>{c.name}</span>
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
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

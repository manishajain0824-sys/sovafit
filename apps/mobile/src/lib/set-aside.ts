// Audit R1: the offer to reopen a workout set aside after 3 h with numbers typed but nothing ticked, kept in the log
// store (.setAside) so Today shows it after a restart and whatever other note shows. The provider (use-active-log)
// calls these at each step, so the rules are tested here against a real store.
//
// A closed offer (the client tapped "Discard it", or started the same workout again) stays stored as a marker, so the
// same set-aside, still sitting in the store until it uploads, is not offered again on the next open. A later set-aside
// of the same log (reopened, then forgotten again) has a different setAsideAt and is offered afresh.
import type { WorkoutLogDoc } from '@caltracker/shared';
import { offerAfterStart, offerOpen, setAsideOffer, type SetAsideOffer } from './active-log-logic';
import type { LogStore } from './log-store';

/** What the screen shows after a log ended: the offer (Today's card), or the name for the "too late" note. */
export type Remembered = { offer: SetAsideOffer } | { tooLate: string } | null;

const same = (a: SetAsideOffer | null, b: SetAsideOffer) => a !== null && a.logId === b.logId && a.setAsideAt === b.setAsideAt;

/**
 * A log ended (or sits ended in the store). Saves the offer before anything uploads it away; awaited by the caller.
 * Null when there is nothing to offer, or this very set-aside was already offered (open or closed).
 */
export async function rememberSetAside(store: LogStore, log: WorkoutLogDoc, nowMs: number): Promise<Remembered> {
  const offer = setAsideOffer(log);
  if (!offer) return null;
  const stored = await store.loadSetAside();
  if (same(stored, offer)) return null;
  if (!offerOpen(offer, nowMs)) return { tooLate: offer.name };
  await store.saveSetAside(offer);
  return { offer };
}

/**
 * On open: the open offer to show, or null. One past its 24 h is forgotten. A set-aside log still in the active slot
 * (the app was closed before its offer was saved) is offered now.
 */
export async function openOffer(store: LogStore, active: WorkoutLogDoc | null, nowMs: number): Promise<SetAsideOffer | null> {
  if (active) await rememberSetAside(store, active, nowMs);
  const offer = await store.loadSetAside();
  if (!offer || offer.closed) return null;
  if (offerOpen(offer, nowMs)) return offer;
  await store.saveSetAside(null);
  return null;
}

/**
 * A workout is on screen to log (started, or resumed from this phone or another): the same workout ends the offer,
 * so the old copy can never be reopened beside it and counted twice. Returns the offer it closed, or null.
 */
export async function closeOnStart(store: LogStore, started: WorkoutLogDoc): Promise<SetAsideOffer | null> {
  const offer = await store.loadSetAside();
  if (!offer || offer.closed || offerAfterStart(offer, started) !== null) return null;
  await store.saveSetAside({ ...offer, closed: true });
  return offer;
}

/**
 * A workout started or resumed: closeOnStart, and `shown`, which turns the offer on Today's card into the one to show
 * next (for a state setter). When the store fails (reported through `onError`), the card still drops an offer for the
 * same workout (offerAfterStart), so the old copy can never be reopened beside the new one and counted twice.
 */
export async function endOfferOnStart(
  store: LogStore,
  started: WorkoutLogDoc,
  onError: (e: unknown) => void,
): Promise<{ closed: SetAsideOffer | null; shown: (offer: SetAsideOffer | null) => SetAsideOffer | null }> {
  let failed = false;
  const closed = await carryOn(() => closeOnStart(store, started), null, (e) => {
    failed = true;
    onError(e);
  });
  if (closed) return { closed, shown: () => null };
  return { closed: null, shown: (offer) => (failed ? offerAfterStart(offer, started) : offer) };
}

/** The client tapped "Discard it": the workout stays discarded and is not offered again. */
export async function discardOffer(store: LogStore): Promise<void> {
  const offer = await store.loadSetAside();
  if (offer && !offer.closed) await store.saveSetAside({ ...offer, closed: true });
}

/** The log was reopened: its offer is done. */
export async function closeOnReopen(store: LogStore, logId: string): Promise<void> {
  if ((await store.loadSetAside())?.logId === logId) await store.saveSetAside(null);
}

/**
 * The offer is a nicety: a storage failure while saving or reading it must never stop the log ending, the screen getting
 * ready or the workout starting. Runs `work`; on an error, reports it and gives `fallback`.
 */
export async function carryOn<T>(work: () => Promise<T>, fallback: T, onError: (e: unknown) => void): Promise<T> {
  try {
    return await work();
  } catch (e) {
    onError(e);
    return fallback;
  }
}

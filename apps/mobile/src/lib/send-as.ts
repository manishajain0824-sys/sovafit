import { isSignedInAs } from './me';
import { OutboxSendError } from './outbox';
import { waitForWriter, WRITER_AWAY } from './writer-name';

// A queue (form answers, messages, group messages, meals) belongs to the person who wrote into it, and it keeps trying
// for as long as its provider lives. If that person's sign-in is lost and someone else signs in on the same phone
// before the queue is stopped (a password reset link opened while the app is open), a waiting item would be accepted
// by the server as the other person. So a queue's send goes through here: it only sends while its own writer is the
// one signed in; otherwise the item waits and is tried again, exactly as with no signal.

function sendAs<T, R>(
  userId: string,
  send: (item: T, writerHere: () => boolean, writer: string) => Promise<R>,
  wait: () => Error,
  /** True for a failure that is kept as it is even when the writer is gone (no signal already waits). */
  keep: (e: unknown) => boolean,
): (item: T) => Promise<R> {
  const here = () => isSignedInAs(userId);
  return async (item) => {
    if (!here()) throw wait();
    let sent: R;
    try {
      sent = await send(item, here, userId);
    } catch (e) {
      // The writer changed while this was running: whatever the server answered, it answered someone else's request.
      if (!here() && !keep(e)) throw wait();
      throw e;
    }
    // The same for a success: the database lets someone else change nothing and reports no error (a delete or an update
    // of a row that is not theirs). The item stays and goes again as its writer; every send here is safe to repeat.
    if (!here()) throw wait();
    return sent;
  };
}

const isNetwork = (e: unknown) => e instanceof OutboxSendError && e.kind === 'network';

/**
 * For createOutbox and createFoodQueue: 'network' keeps the item waiting and schedules a retry. `send` also gets a check
 * that the writer is still signed in (for a long send) and the writer's id, to name in the row it inserts.
 */
export function sendAsOutbox<T, R>(userId: string, send: (item: T, writerHere: () => boolean, writer: string) => Promise<R>): (item: T) => Promise<R> {
  return sendAs(userId, send, waitForWriter, isNetwork);
}

/** For createFormQueue: anything but a FormRefusedError counts as no signal, so the answer is kept and retried. */
export function sendAsForm<T, R>(userId: string, send: (item: T, writerHere: () => boolean, writer: string) => Promise<R>): (item: T) => Promise<R> {
  return sendAs(userId, send, () => new Error(WRITER_AWAY), () => false);
}

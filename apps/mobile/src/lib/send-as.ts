import { isSignedInAs } from './me';
import { OutboxSendError } from './outbox';

// A queue (form answers, messages, group messages, meals) belongs to the person who wrote into it, and it keeps trying
// for as long as its provider lives. If that person's sign-in is lost and someone else signs in on the same phone
// before the queue is stopped (a password reset link opened while the app is open), a waiting item would be accepted
// by the server as the other person. So a queue's send goes through here: it only sends while its own writer is the
// one signed in; otherwise the item waits and is tried again, exactly as with no signal.
const WAIT = 'Waiting for its writer to be signed in.';

function sendAs<T, R>(userId: string, send: (item: T) => Promise<R>, wait: () => Error): (item: T) => Promise<R> {
  return (item) => (isSignedInAs(userId) ? send(item) : Promise.reject(wait()));
}

/** For createOutbox and createFoodQueue: 'network' keeps the item waiting and schedules a retry. */
export function sendAsOutbox<T, R>(userId: string, send: (item: T) => Promise<R>): (item: T) => Promise<R> {
  return sendAs(userId, send, () => new OutboxSendError('network', WAIT));
}

/** For createFormQueue: anything but a FormRefusedError counts as no signal, so the answer is kept and retried. */
export function sendAsForm<T, R>(userId: string, send: (item: T) => Promise<R>): (item: T) => Promise<R> {
  return sendAs(userId, send, () => new Error(WAIT));
}

// No app state in here (send-as.ts holds who is signed in), so the pure send rules (food-send.ts) can use it.
import { isSignedOutAnswer } from './network-failure';
import { OutboxSendError } from './outbox';

export const WRITER_AWAY = 'Waiting for its writer to be signed in.';

/** What a queue says for an item that goes again once its writer is the one signed in. */
export const waitForWriter = (): OutboxSendError => new OutboxSendError('network', WRITER_AWAY);

/**
 * A meal and a group message name their writer in the row they insert (client_id, sender_id): the database accepts
 * only the caller's own id there (migration 20261226100000), so an item that goes out as someone else is refused
 * instead of saved as them. A database from before that migration refuses the column itself, for everyone: true for
 * that answer only ("permission denied for table ..."), never for the row-level refusal or a signed-out answer. The
 * caller then sends the row once more without the name, as every earlier version of the app does.
 */
export function writerNotNameable(error: { code?: string | undefined; message: string }, status: number | undefined): boolean {
  return error.code === '42501' && !isSignedOutAnswer(status) && /^permission denied for (table|column) /i.test(error.message);
}

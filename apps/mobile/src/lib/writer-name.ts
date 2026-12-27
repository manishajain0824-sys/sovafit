// No app state in here (send-as.ts holds who is signed in), so the pure send rules (food-send.ts) can use it.
import { OutboxSendError } from './outbox';

export const WRITER_AWAY = 'Waiting for its writer to be signed in.';

/** What a queue says for an item that goes again once its writer is the one signed in. */
export const waitForWriter = (): OutboxSendError => new OutboxSendError('network', WRITER_AWAY);

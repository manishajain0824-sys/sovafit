import { diffDays, localDateOf, sorePlaces, type IsoDate } from '@caltracker/shared';
import { firstName } from './skill-base';
import type { SovaClient, SovaReads } from './tools';

// The note on a workout draft that its client wrote about something sore (MJ, 1 Jan 2027). For the coach's eyes only:
// it is found here in the page and drawn by the draft card. It is never put in the draft, the answer, the thread or the
// saved chat, so nothing a client wrote, nor anything worked out from it, can reach the model.

const SORE_DAYS = 14;

/** "Jordan mentioned a sore left knee"; null when nothing was found or the messages could not be read. */
export async function soreLine(read: SovaReads['messages'], client: SovaClient, today: IsoDate): Promise<string | null> {
  try {
    const recent = (await read(client.id)).filter((m) => m.from === 'client' && diffDays(localDateOf(m.at), today) <= SORE_DAYS);
    const places = sorePlaces(recent.map((m) => m.text));
    return places.length ? `${firstName(client.name)} mentioned a sore ${places.join(' and ')} in a message: check the exercises` : null;
  } catch {
    return null;
  }
}

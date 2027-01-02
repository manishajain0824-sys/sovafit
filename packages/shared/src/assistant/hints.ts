import { plain } from './client-switch';

// Small things our own code reads from plain words, so the model needs no longer prompt and no extra call
// (apps/web lib/sova). Strict on purpose: no match means Sova works as it did without them.

const WAITS =
  /\bwait(ing)?\b[^.?!]*\b(reply|replies|response|answer|hear|on me|for me)\b|\b(unread|unanswered)\b|\b(need|have|owe|should|haven't|havent|not|yet)\b[^.?!]*\b(repl(y|ied)|respond(ed)?|answer(ed)?|(get|got|write|written) back)\b/i;
const MORE_THAN_MESSAGES = /\bneeds? (me|my|attention)\b|\b(train(ed|ing)?|workouts?|sessions?)\b/i;
/** "Is anyone waiting for a reply?": about messages only, not about who stopped training. */
export const asksWhoWaits = (question: string): boolean => WAITS.test(plain(question)) && !MORE_THAN_MESSAGES.test(plain(question));

const ASKS = new RegExp(
  String.raw`^\s*(?:(?:ok|okay|please|now|then|and|hey|sova|can you|could you|would you|i want(?: you)? to|i need(?: you)? to|i'd like(?: you)? to)[\s,.!]+)*` +
    '(?:delete|remove|cancel|stop|end|archive|pause|refund|charge|bill|block|deactivate|close|create|add|make|build|write|plan|design|set|change|update|edit|turn|switch|rename|assign|move|schedule|book|reset|upgrade|downgrade|export|import|upload)\\b',
  'i',
);
/** Requests Sova never carries out, whichever tools are open. */
const NEVER = /^\s*(?:(?:please|can you|could you|would you|now|sova)[\s,.!]+)*(?:delete|refund|charge|deactivate|block)\b/i;
const PROGRAM = /\bprogram(me)?s?\b|\b\d+[- ]?weeks?\b/i;
/** Pages about things Sova never changes, whichever tools are open. */
const ACCOUNT: readonly string[] = ['/subscription', '/profile'];

/**
 * The words above the page links when the model answered a request with links alone. Null: the coach asked where
 * something is, or for something Sova can make (`open`: its tools are open).
 */
export function cannotDoLine(question: string, routes: readonly string[], open: boolean): string | null {
  const q = plain(question);
  if (!ASKS.test(q)) return null;
  if (routes.includes('/programs') && PROGRAM.test(q)) return 'I build one workout at a time, not a whole program. You can build a program here:';
  return !open || NEVER.test(q) || routes.some((r) => ACCOUNT.includes(r)) ? 'I can’t do that for you, so nothing has changed. This is where to look:' : null;
}

const LENGTH = /\b(\d{2,3})\s*(?:-\s*)?min(?:ute)?s?\b(?!\s*(?:of\s+)?(?:warm|cool|rest|walk|run|bike|cardio))/gi;
/** How many exercises fill the session length the coach typed; null when none was typed. */
export function lengthHint(words: string): string | null {
  const typed = [...words.matchAll(LENGTH)].map((m) => Number(m[1])).filter((n) => n >= 10 && n <= 120).at(-1);
  const minutes = typed ?? (/\b(an|one|1)[- ]hour\b/i.test(words) ? 60 : null);
  if (minutes === null) return null;
  const count = minutes <= 10 ? '3' : minutes <= 20 ? '4 to 5' : minutes <= 30 ? '5 to 6' : minutes <= 45 ? '6 to 7' : '7 to 9';
  return `For ${minutes} minutes: ${count} exercises, unless the coach listed them. Cover the whole body, legs included, unless the coach named a part.`;
}

const SIDE = '(?:(left|right)\\s+)?';
const JOINT = new RegExp(`\\b${SIDE}(knee|shoulder|hip|ankle|wrist|elbow|neck|achilles)s?\\b(?!\\s+(?:thrust|hinge|press|raise|tap|circle|drive|abduction|push))|\\b(?:(lower|upper)|my|the)\\s+(back)\\b`, 'gi');
const MUSCLE = new RegExp(`\\b${SIDE}(hamstring|groin|calf|quad)s?\\b`, 'gi');
const SORE = /\b(sore|hurt(s|ing)?|pain(s|ful)?|ach(e|es|ing|y)|injur(y|ed)|strain(ed)?|sprain(ed)?|tweaked|twinge|niggle|swollen|flar(e|ed|ing)( up)?)\b/i;
/** A sore muscle is ordinary after training; a hurt one is not. */
const HURT_MUSCLE = /\b(pulled|strain(ed)?|tweaked|tore|torn|injur(y|ed))\b/i;
const OVER = /\b(no|not|never|without|no longer|stopped|doesn't|don't|isn't|aren't|didn't)\s+(\w+\s+)?(sore|hurt\w*|pain\w*|ach\w*)\b|\bpain[- ]free\b|\bhealed\b|\b(fine|better|good|ok|okay) now\b|\b(is|feels|are|feel) (fine|great)\b/i;

/** "Not better now", "isn't fine now": still sore, so not over. */
const NOT_OVER = /\b(not|isn't|aren't|doesn't feel|don't feel)\s+(\w+\s+)?(fine|better|good|ok|okay|great)( now)?\b/gi;
/** "Shoulder is fine now, knee hurts": cut where one thing is over and another still hurts. */
function clauses(part: string): string[] {
  const over = OVER.exec(part);
  return over && SORE.test(part.replace(over[0], ' ')) ? part.split(/,|\b(?:and|though|while)\b/i) : [part];
}

/**
 * The places a client's messages (oldest first) say are sore or hurt: "left knee". Only these fixed words are ever
 * returned, never the client's own sentence. Left and right are two places; "my knee" is one of unknown side.
 */
export function sorePlaces(messages: readonly string[]): string[] {
  const found: { place: string; side: string | undefined }[] = [];
  const drop = (gone: (f: { place: string; side: string | undefined }) => boolean) => found.splice(0, found.length, ...found.filter((f) => !gone(f)));
  for (const part of messages.flatMap((m) => plain(m).replace(NOT_OVER, ' ').split(/[.!?\n;]+|\bbut\b/i)).flatMap(clauses)) {
    const over = OVER.test(part);
    const places = [...(over || SORE.test(part) ? part.matchAll(JOINT) : []), ...(over || HURT_MUSCLE.test(part) ? part.matchAll(MUSCLE) : [])];
    for (const m of places) {
      const place = (m[2] ?? m[4])!.toLowerCase();
      const side = (m[1] ?? m[3])?.toLowerCase();
      if (over) drop((f) => f.place === place && (!side || f.side === side));
      else if (side) {
        drop((f) => f.place === place && !f.side);
        if (!found.some((f) => f.place === place && f.side === side)) found.push({ place, side });
      } else if (!found.some((f) => f.place === place)) found.push({ place, side });
    }
  }
  return found.map((f) => (f.side ? `${f.side} ${f.place}` : f.place));
}

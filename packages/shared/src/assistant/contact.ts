// Email addresses and phone numbers are taken out of everything a coach types or pastes and everything a client wrote,
// on the server, before it goes to the AI provider (request.ts). Sets, weights, calories, dates and ids stay. Every
// step reads the text once: no pattern here can be made slow by what is in the text.

export const EMAIL_REMOVED = '[email removed]';
export const PHONE_REMOVED = '[phone removed]';

// ---------------------------------------------------------------------------------------------------------------------
// Email: from each @, outwards.

const LOCAL = /[\p{L}\p{N}._%+'’-]/u;
const DOMAIN = /[\p{L}\p{N}.-]/u;
const LETTERS = /^(?:\p{L}+|xn--[a-z0-9-]+)$/iu;
/** The longest a name and a domain can be. */
const LOCAL_MAX = 64;
const DOMAIN_MAX = 253;

/** Where the domain that starts at `from` ends, or -1 when it is not one. */
function domainEnd(text: string, from: number): number {
  let to = from;
  while (to < text.length && to - from < DOMAIN_MAX && DOMAIN.test(text[to]!)) to++;
  const labels = text.slice(from, to).split('.');
  while (labels.length > 1 && !(labels.at(-1)!.length >= 2 && LETTERS.test(labels.at(-1)!))) labels.pop();
  return labels.length > 1 && labels[0] !== '' ? from + labels.join('.').length : -1;
}

function withoutEmails(text: string): string {
  let out = '';
  let done = 0;
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    let from = at;
    while (from > done && at - from < LOCAL_MAX && LOCAL.test(text[from - 1]!)) from--;
    // In a tool result "\n" is two characters: the n is not part of the name.
    if (from < at && from > 0 && text[from - 1] === '\\' && /[nrtbf]/.test(text[from]!)) from++;
    if (from === at) continue;
    const to = domainEnd(text, at + 1);
    // "5x5@70.kg" is sets at a weight.
    if (to < 0 || (/^\d+x\d+$/i.test(text.slice(from, at)) && /^\d+\./.test(text.slice(at + 1, to)))) continue;
    out += text.slice(done, from) + EMAIL_REMOVED;
    done = to;
  }
  return out + text.slice(done);
}

// ---------------------------------------------------------------------------------------------------------------------
// Phone: runs of digits and the marks written between them, then the shape of the groups.

/** Ids, dates and times: never part of a phone number. */
const KEEP =
  /((?<![\da-z-])[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?![\da-z])|(?<!\d)(?:19|20)\d\d-[01]\d-[0-3]\d(?!\d)(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)?)?|(?<!\d)\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d\d(?!\d)|(?<![\d./-])\d{1,2}[./-]\d{1,2}[./-]\d\d(?![./-]?\d))/i;
const RUN = /\d[\d ()./\u00A0\u202F\u2010-\u2013-]*/g;
const SAYS_PHONE = /(?:\b(?:phone|telephone|tel|mobile|cell|whatsapp|sms)\b|\b(?:call|text|ring|reach|phone) (?:me|us|him|her|them)\b|\bmy number\b)/i;
const COUNTED = /^ ?(?:kgs?|lbs?|kcal|cals?|calories|steps|reps|sets|g|ml|m|km|mi|miles|secs?|seconds|mins?|minutes|x|×|%)(?![a-z])/i;
/** A number worked out by code, such as 183.33333333333334. */
const DECIMAL = /^\d{1,6}\.\d{11,}$/;
const isDay = (d: string) => /^(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(d);

function isPhone(run: string, before: string, after: string): boolean {
  if (DECIMAL.test(run)) return false;
  const groups = run.match(/\d+/g) ?? [];
  // One number written in one go: no set, weight, calorie or step count is this long.
  if (groups.some((g) => g.length >= 8 && !isDay(g))) return true;
  const total = groups.reduce((n, g) => n + g.length, 0);
  if (/\+\(?$/.test(before) && total >= 8) return true;
  if (total >= 7 && groups.some((g) => g.length >= 3) && !groups.every((g) => g.length === 3 && g.endsWith('0')) && !COUNTED.test(after) && SAYS_PHONE.test(before.split(/\d/).at(-1)!)) return true;
  if (COUNTED.test(after)) return false;
  // 1800-2200, 8000-10000, 100 200 3000: round numbers are targets and loads.
  const round = groups.every((g) => (g.length >= 4 ? g.endsWith('00') : g.endsWith('0') || g.endsWith('5')));
  if (round && !/^\d{3}\)/.test(run)) return false;
  return groups.some((g, i) => {
    const left = groups.slice(i, i + 6);
    const digits = left.reduce((n, x) => n + x.length, 0);
    // 020 7946 0958, 06 12 34 56 78, 07911 123456: a number dialled with its 0.
    if (g.length >= 2 && g.startsWith('0') && digits >= 9 && digits <= 13) return true;
    // 555 123 4567.
    if (g.length === 3 && groups[i + 1]?.length === 3 && groups[i + 2]?.length === 4) return true;
    // 98765 43210.
    return g.length >= 5 && digits >= 9 && digits <= 15;
  });
}

function withoutPhones(text: string): string {
  let last = 0;
  let out = '';
  for (const m of text.matchAll(RUN)) {
    // What follows the last digit (a full stop, a closing bracket) is not part of the number.
    let end = m[0].length;
    while (!/\d/.test(m[0][end - 1]!)) end--;
    const run = m[0].slice(0, end);
    if (run.length < 7) continue;
    const to = m.index + end;
    if (!isPhone(run, text.slice(Math.max(last, m.index - 30), m.index), text.slice(to, to + 12))) continue;
    let from = m.index;
    while (from > last && /[+(]/.test(text[from - 1]!)) from--;
    out += text.slice(last, from) + PHONE_REMOVED;
    last = to;
  }
  return out + text.slice(last);
}

/** The text without email addresses and phone numbers. Plain text, or a tool result's JSON. */
export const withoutContacts = (text: string): string =>
  withoutEmails(text)
    .split(KEEP)
    .map((part, i) => (i % 2 ? part : withoutPhones(part)))
    .join('');

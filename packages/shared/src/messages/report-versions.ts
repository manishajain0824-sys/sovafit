// What a coach sees about an edited message in a group-chat report: the line ("Edited 2 times, also after the report")
// and the rows under it. Pure rules only; the database gives the rows (chat_report_earlier_words), the page does the reading.

/** One kept version of the message, as the database gives it: the words, and when they were replaced. */
export type ReportVersionRow = { body: string; replacedAt: string };

/** The number the page may send to the browser: no words. `after`: whether edits came after the report was made. */
export type ReportVersionFacts = { edits: number; after: 'none' | 'some' | 'all' };

const at = (iso: string): number => Date.parse(iso);

/**
 * After a delete, the database also keeps the last wording as a row. It is the row replaced at or after the message's
 * deleted_at (the same moment); it is not an edit. Returns its index, or -1.
 */
function lastWordingIndex(rows: readonly ReportVersionRow[], deletedAt: string | null): number {
  if (deletedAt == null || rows.length === 0) return -1;
  const last = rows.length - 1;
  return at(rows[last]!.replacedAt) >= at(deletedAt) ? last : -1;
}

/** Sorted oldest first (the database already does; this keeps the rule here too). Times are compared by value. */
function sorted(rows: readonly ReportVersionRow[]): ReportVersionRow[] {
  return rows.map((r, i) => ({ r, i })).sort((a, b) => at(a.r.replacedAt) - at(b.r.replacedAt) || a.i - b.i).map((x) => x.r);
}

/**
 * A message reported with photos and no words, and given words afterwards. edit_group_message keeps no version for an
 * empty original, so that one edit has no row: it is counted here, and it always came after the report (an edit can
 * never make the words blank again, so blank reported words plus an edited_at after the report means exactly one).
 */
export function wordsCameLater(input: { reportedBody: string | null; reportedAt: string; editedAt: string | null }): boolean {
  return (input.reportedBody ?? '').trim() === '' && input.editedAt != null && at(input.editedAt) > at(input.reportedAt);
}

export function reportVersionFacts(input: {
  rows: readonly ReportVersionRow[];
  deletedAt: string | null;
  reportedAt: string;
  reportedBody: string | null;
  editedAt: string | null;
}): ReportVersionFacts {
  const rows = sorted(input.rows);
  const hidden = wordsCameLater(input) ? 1 : 0;
  const finalAt = lastWordingIndex(rows, input.deletedAt);
  const edits = finalAt === -1 ? rows : rows.slice(0, finalAt);
  const reported = at(input.reportedAt);
  const afterCount = edits.filter((r) => at(r.replacedAt) > reported).length + hidden;
  const total = edits.length + hidden;
  return { edits: total, after: afterCount === 0 ? 'none' : afterCount === total ? 'all' : 'some' };
}

/** The line text. null facts = the number could not be read: just "Edited". No edits: no line (null). */
export function reportEditedLabel(facts: ReportVersionFacts | null): string | null {
  if (facts === null) return 'Edited';
  if (facts.edits <= 0) return null;
  const times = facts.edits === 1 ? 'once' : `${facts.edits} times`;
  if (facts.after === 'all') return `Edited ${times}, after the report`;
  if (facts.after === 'some') return `Edited ${times}, also after the report`;
  return `Edited ${times}`;
}

export type ReportVersionKind = 'until' | 'now' | 'lastDeleted' | 'lastRemoved';
export type ReportVersionLine = {
  kind: ReportVersionKind;
  /** When this version was replaced (until) or the message was deleted or removed; null for "In the chat now". */
  at: string | null;
  body: string;
  /** The words are the reported ones: show "As reported" in their place (the time stays). */
  asReported: boolean;
};

/**
 * The rows under the line, oldest first. `deletedBy`: who emptied it ('sender' or 'coach'), null when it is not deleted.
 * `currentBody`: the words in the chat now (null when not read or not wanted); never used for a deleted message.
 */
export function reportVersionRows(input: {
  rows: readonly ReportVersionRow[];
  reportedBody: string;
  reportedAt: string;
  deletedAt: string | null;
  deletedBy: 'sender' | 'coach' | null;
  currentBody: string | null;
  editedAt: string | null;
}): ReportVersionLine[] {
  const rows = sorted(input.rows);
  const finalAt = lastWordingIndex(rows, input.deletedAt);
  const earlier = finalAt === -1 ? rows : rows.slice(0, finalAt);
  const out: ReportVersionLine[] = earlier.map((r) => ({ kind: 'until', at: r.replacedAt, body: r.body, asReported: r.body === input.reportedBody }));
  if (finalAt !== -1) {
    const last = rows[finalAt]!;
    out.push({ kind: input.deletedBy === 'coach' ? 'lastRemoved' : 'lastDeleted', at: input.deletedAt, body: last.body, asReported: last.body === input.reportedBody });
  } else if (input.deletedAt == null && input.currentBody != null) {
    const reported = at(input.reportedAt);
    if (wordsCameLater(input) || earlier.some((r) => at(r.replacedAt) > reported)) {
      out.push({ kind: 'now', at: null, body: input.currentBody, asReported: input.currentBody === input.reportedBody });
    }
  }
  return out;
}

/** "Shown until 5:31 pm", or "Shown until Dec 24, 5:31 pm" on another day. The coach's own clock and time zone. */
export function shownUntilLabel(iso: string, now: Date, opts: { timeZone?: string; locale?: string } = {}): string {
  return `Shown until ${clockLabel(iso, now, opts)}`;
}

/** "5:52 pm" or "Dec 24, 5:52 pm", for "Last version, deleted 5:52 pm". */
export function clockLabel(iso: string, now: Date, opts: { timeZone?: string; locale?: string } = {}): string {
  const locale = opts.locale ?? 'en-US';
  const tz = opts.timeZone === undefined ? {} : { timeZone: opts.timeZone };
  const date = new Date(iso);
  const day = (d: Date) => new Intl.DateTimeFormat(locale, { ...tz, year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat(locale, { ...tz, hour: 'numeric', minute: '2-digit' }).format(date).replace(/\s/g, ' ').replace(/ ?(AM|PM)$/i, (m) => m.toLowerCase());
  if (day(date) === day(now)) return time;
  const md = new Intl.DateTimeFormat(locale, { ...tz, month: 'short', day: 'numeric' }).format(date);
  return `${md}, ${time}`;
}

export const photoCountLabel = (n: number): string => (n === 1 ? '1 photo' : `${n} photos`);

/** The sentence's tail for a deleted message with photos and no words. */
export function reportDeletedSentence(photos: number): string {
  return `It was ${photos === 1 ? 'a photo' : `${photos} photos`} without words, and reports don’t keep photos.`;
}

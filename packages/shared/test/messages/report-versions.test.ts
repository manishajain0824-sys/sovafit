import { describe, expect, it } from 'vitest';
import {
  photoCountLabel,
  reportDeletedSentence,
  reportEditedLabel,
  wordsCameLater,
  reportVersionFacts,
  reportVersionRows,
  shownUntilLabel,
} from '../../src';

const T = (hhmm: string) => `2026-12-24T${hhmm}:00.000Z`;
const REPORTED_AT = T('17:35');

describe('reportVersionFacts', () => {
  it('no rows: no edits, no line', () => {
    expect(reportVersionFacts({ rows: [], deletedAt: null, reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 0, after: 'none' });
  });
  it('counts one row per edit', () => {
    const rows = [{ body: 'a', replacedAt: T('17:31') }];
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 1, after: 'none' });
  });
  it('after the delete, the last row is the last wording, not an edit', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:31') },
      { body: 'b', replacedAt: T('17:40') },
      { body: 'c', replacedAt: T('17:52') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 2, after: 'some' });
  });
  it('never edited, then deleted: one row, no edits', () => {
    const rows = [{ body: 'a', replacedAt: T('17:52') }];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 0, after: 'none' });
  });
  it('the last wording of a deleted message never counts as after the report', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:31') },
      { body: 'b', replacedAt: T('17:52') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 1, after: 'none' });
  });
  it('all edits after the report', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:40') },
      { body: 'b', replacedAt: T('17:50') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: REPORTED_AT, reportedBody: 'reported', editedAt: null })).toEqual({ edits: 2, after: 'all' });
  });
  it('compares times by value, not as text (other offset, other digits)', () => {
    const rows = [{ body: 'a', replacedAt: '2026-12-24T23:36:00+05:30' }]; // 18:06 UTC, after 17:35 UTC
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: '2026-12-24T17:35:00.000Z', reportedBody: 'reported', editedAt: null }).after).toBe('all');
    const early = [{ body: 'a', replacedAt: '2026-12-24T22:59:00+05:30' }]; // 17:29 UTC, before
    expect(reportVersionFacts({ rows: early, deletedAt: null, reportedAt: '2026-12-24T17:35:00.000Z', reportedBody: 'reported', editedAt: null }).after).toBe('none');
  });
});

describe('reportEditedLabel', () => {
  it.each([
    [{ edits: 1, after: 'none' }, 'Edited once'],
    [{ edits: 2, after: 'none' }, 'Edited 2 times'],
    [{ edits: 3, after: 'some' }, 'Edited 3 times, also after the report'],
    [{ edits: 1, after: 'all' }, 'Edited once, after the report'],
    [{ edits: 2, after: 'all' }, 'Edited 2 times, after the report'],
  ] as const)('%j', (facts, text) => {
    expect(reportEditedLabel(facts)).toBe(text);
  });
  it('no edits: no line', () => {
    expect(reportEditedLabel({ edits: 0, after: 'none' })).toBeNull();
  });
  it('number unreadable: just Edited', () => {
    expect(reportEditedLabel(null)).toBe('Edited');
  });
});

describe('reportVersionRows', () => {
  const base = { reportedBody: 'reported', editedAt: null as string | null, currentBody: null as string | null, deletedAt: null as string | null, deletedBy: 'removed' as 'sender' | 'coach' | null, reportedAt: REPORTED_AT };
  it('before the report only: earlier rows, no last row, oldest first', () => {
    const rows = [
      { body: 'one', replacedAt: T('17:20') },
      { body: 'two', replacedAt: T('17:31') },
    ];
    const out = reportVersionRows({ ...base, rows, currentBody: 'reported', deletedBy: null });
    expect(out).toEqual([
      { kind: 'until', at: T('17:20'), body: 'one', asReported: false },
      { kind: 'until', at: T('17:31'), body: 'two', asReported: false },
    ]);
  });
  it('an earlier version equal to the reported words is "As reported", with its time', () => {
    const rows = [{ body: 'reported', replacedAt: T('17:40') }];
    const out = reportVersionRows({ ...base, rows, currentBody: 'changed', deletedBy: null });
    expect(out[0]).toEqual({ kind: 'until', at: T('17:40'), body: 'reported', asReported: true });
    expect(out[1]).toEqual({ kind: 'now', at: null, body: 'changed', asReported: false });
  });
  it('edited after the report: last row is In the chat now', () => {
    const rows = [{ body: 'old', replacedAt: T('17:50') }];
    expect(reportVersionRows({ ...base, rows, currentBody: 'now words', deletedBy: null }).at(-1)).toEqual({ kind: 'now', at: null, body: 'now words', asReported: false });
  });
  it('changed back to the reported words: In the chat now says As reported', () => {
    const rows = [{ body: 'old', replacedAt: T('17:50') }];
    expect(reportVersionRows({ ...base, rows, currentBody: 'reported', deletedBy: null }).at(-1)).toEqual({ kind: 'now', at: null, body: 'reported', asReported: true });
  });
  it('current words unreadable: no last row', () => {
    const rows = [{ body: 'old', replacedAt: T('17:50') }];
    expect(reportVersionRows({ ...base, rows, currentBody: null, deletedBy: null })).toHaveLength(1);
  });
  it('sender deleted: last version, deleted, with the delete time', () => {
    const rows = [
      { body: 'first', replacedAt: T('17:31') },
      { body: 'reported', replacedAt: T('17:40') },
      { body: 'See you all Friday!', replacedAt: T('17:52') },
    ];
    const out = reportVersionRows({ ...base, rows, deletedAt: T('17:52'), deletedBy: 'sender' });
    expect(out.map((r) => r.kind)).toEqual(['until', 'until', 'lastDeleted']);
    expect(out[1]?.asReported).toBe(true);
    expect(out[2]).toEqual({ kind: 'lastDeleted', at: T('17:52'), body: 'See you all Friday!', asReported: false });
  });
  it('coach removed: last version, removed', () => {
    const rows = [{ body: 'x', replacedAt: T('17:52') }];
    expect(reportVersionRows({ ...base, rows, deletedAt: T('17:52'), deletedBy: 'coach' })[0]?.kind).toBe('lastRemoved');
  });
  it('last wording equal to the reported words: Last version with As reported under it', () => {
    const rows = [
      { body: 'first', replacedAt: T('17:40') },
      { body: 'reported', replacedAt: T('17:52') },
    ];
    expect(reportVersionRows({ ...base, rows, deletedAt: T('17:52'), deletedBy: 'sender' }).at(-1)).toEqual({ kind: 'lastDeleted', at: T('17:52'), body: 'reported', asReported: true });
  });
  it('a deleted message never also gets In the chat now', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:50') },
      { body: 'b', replacedAt: T('17:52') },
    ];
    const out = reportVersionRows({ ...base, rows, currentBody: 'ignored', deletedAt: T('17:52'), deletedBy: 'sender' });
    expect(out.map((r) => r.kind)).toEqual(['until', 'lastDeleted']);
  });
});

describe('a photo-only message that got words later (no version row for the empty original)', () => {
  const photo = { reportedBody: '', reportedAt: REPORTED_AT };
  it('wordsCameLater: blank reported words and edited_at after the report, compared by value', () => {
    expect(wordsCameLater({ ...photo, editedAt: T('17:50') })).toBe(true);
    expect(wordsCameLater({ ...photo, editedAt: T('17:20') })).toBe(false);
    expect(wordsCameLater({ ...photo, editedAt: null })).toBe(false);
    expect(wordsCameLater({ reportedBody: 'words', reportedAt: REPORTED_AT, editedAt: T('17:50') })).toBe(false);
    expect(wordsCameLater({ reportedBody: null, reportedAt: REPORTED_AT, editedAt: '2026-12-24T23:36:00+05:30' })).toBe(true);
  });
  it('one such edit: Edited once, after the report; opened, only In the chat now', () => {
    const facts = reportVersionFacts({ ...photo, rows: [], deletedAt: null, editedAt: T('17:50') });
    expect(facts).toEqual({ edits: 1, after: 'all' });
    expect(reportEditedLabel(facts)).toBe('Edited once, after the report');
    expect(reportVersionRows({ ...photo, rows: [], deletedAt: null, deletedBy: null, editedAt: T('17:50'), currentBody: 'caption' })).toEqual([{ kind: 'now', at: null, body: 'caption', asReported: false }]);
  });
  it('then a second edit: 2 times, after the report; Shown until for the first words, then In the chat now', () => {
    const rows = [{ body: 'first words', replacedAt: T('18:00') }];
    const input = { ...photo, rows, deletedAt: null, editedAt: T('18:00') };
    expect(reportEditedLabel(reportVersionFacts(input))).toBe('Edited 2 times, after the report');
    expect(reportVersionRows({ ...input, deletedBy: null, currentBody: 'second' }).map((r) => [r.kind, r.body])).toEqual([['until', 'first words'], ['now', 'second']]);
  });
  it('then deleted or removed: Last version with the kept words', () => {
    const rows = [{ body: 'caption', replacedAt: T('18:10') }];
    const input = { ...photo, rows, deletedAt: T('18:10'), editedAt: T('17:50') };
    expect(reportVersionFacts(input)).toEqual({ edits: 1, after: 'all' });
    expect(reportVersionRows({ ...input, deletedBy: 'sender', currentBody: null })).toEqual([{ kind: 'lastDeleted', at: T('18:10'), body: 'caption', asReported: false }]);
    expect(reportVersionRows({ ...input, deletedBy: 'coach', currentBody: null })[0]?.kind).toBe('lastRemoved');
  });
  it('never edited, photo only, deleted: no edits, no rows', () => {
    const input = { ...photo, rows: [], deletedAt: T('18:10'), editedAt: null };
    expect(reportVersionFacts(input)).toEqual({ edits: 0, after: 'none' });
    expect(reportVersionRows({ ...input, deletedBy: 'sender', currentBody: null })).toEqual([]);
  });
  it('reported words that were not blank never get a hidden edit', () => {
    expect(reportVersionFacts({ rows: [], reportedBody: 'words', reportedAt: REPORTED_AT, deletedAt: null, editedAt: T('17:50') }).edits).toBe(0);
  });
});

describe('shownUntilLabel', () => {
  const now = new Date('2026-12-24T20:00:00Z');
  it('today: only the time', () => {
    expect(shownUntilLabel(T('17:31'), now, { timeZone: 'UTC', locale: 'en-US' })).toBe('Shown until 5:31 pm');
  });
  it('another day: with the date', () => {
    expect(shownUntilLabel('2026-12-23T17:31:00.000Z', now, { timeZone: 'UTC', locale: 'en-US' })).toBe('Shown until Dec 23, 5:31 pm');
  });
  it('uses the given time zone for "today"', () => {
    // 23:30 UTC on the 24th is already the 25th in +05:30.
    expect(shownUntilLabel('2026-12-24T23:30:00.000Z', new Date('2026-12-25T06:00:00Z'), { timeZone: 'Asia/Kolkata', locale: 'en-US' })).toBe('Shown until 5:00 am');
  });
});

describe('photo wording', () => {
  it('counts photos', () => {
    expect(photoCountLabel(1)).toBe('1 photo');
    expect(photoCountLabel(3)).toBe('3 photos');
  });
  it('deleted photo-only message sentence', () => {
    expect(reportDeletedSentence(1)).toBe('It was a photo without words, and reports don’t keep photos.');
    expect(reportDeletedSentence(3)).toBe('It was 3 photos without words, and reports don’t keep photos.');
  });
});

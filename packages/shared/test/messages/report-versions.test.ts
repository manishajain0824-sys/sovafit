import { describe, expect, it } from 'vitest';
import {
  photoCountLabel,
  reportDeletedSentence,
  reportEditedLabel,
  reportVersionFacts,
  reportVersionRows,
  shownUntilLabel,
} from '../../src';

const T = (hhmm: string) => `2026-12-24T${hhmm}:00.000Z`;
const REPORTED_AT = T('17:35');

describe('reportVersionFacts', () => {
  it('no rows: no edits, no line', () => {
    expect(reportVersionFacts({ rows: [], deletedAt: null, reportedAt: REPORTED_AT })).toEqual({ edits: 0, after: 'none' });
  });
  it('counts one row per edit', () => {
    const rows = [{ body: 'a', replacedAt: T('17:31') }];
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: REPORTED_AT })).toEqual({ edits: 1, after: 'none' });
  });
  it('after the delete, the last row is the last wording, not an edit', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:31') },
      { body: 'b', replacedAt: T('17:40') },
      { body: 'c', replacedAt: T('17:52') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT })).toEqual({ edits: 2, after: 'some' });
  });
  it('never edited, then deleted: one row, no edits', () => {
    const rows = [{ body: 'a', replacedAt: T('17:52') }];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT })).toEqual({ edits: 0, after: 'none' });
  });
  it('the last wording of a deleted message never counts as after the report', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:31') },
      { body: 'b', replacedAt: T('17:52') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: T('17:52'), reportedAt: REPORTED_AT })).toEqual({ edits: 1, after: 'none' });
  });
  it('all edits after the report', () => {
    const rows = [
      { body: 'a', replacedAt: T('17:40') },
      { body: 'b', replacedAt: T('17:50') },
    ];
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: REPORTED_AT })).toEqual({ edits: 2, after: 'all' });
  });
  it('compares times by value, not as text (other offset, other digits)', () => {
    const rows = [{ body: 'a', replacedAt: '2026-12-24T23:36:00+05:30' }]; // 18:06 UTC, after 17:35 UTC
    expect(reportVersionFacts({ rows, deletedAt: null, reportedAt: '2026-12-24T17:35:00.000Z' }).after).toBe('all');
    const early = [{ body: 'a', replacedAt: '2026-12-24T22:59:00+05:30' }]; // 17:29 UTC, before
    expect(reportVersionFacts({ rows: early, deletedAt: null, reportedAt: '2026-12-24T17:35:00.000Z' }).after).toBe('none');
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
  const base = { reportedBody: 'reported', currentBody: null as string | null, deletedAt: null as string | null, deletedBy: 'removed' as 'sender' | 'coach' | null, reportedAt: REPORTED_AT };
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

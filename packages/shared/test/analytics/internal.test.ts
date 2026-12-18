import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  isInternalEmail,
  isInternalEmailHash,
  parseInternalEmailHashes,
  parseInternalEmails,
  sha256Hex,
} from '../../src/analytics/internal';

describe('parseInternalEmails', () => {
  it('splits, trims and lowercases a comma-separated list, dropping junk', () => {
    expect(parseInternalEmails(' Owner@Example.com, tester@example.org ,, not-an-email ')).toEqual([
      'owner@example.com',
      'tester@example.org',
    ]);
  });
  it('is empty when unset', () => {
    expect(parseInternalEmails(undefined)).toEqual([]);
    expect(parseInternalEmails('')).toEqual([]);
  });
});

describe('isInternalEmail', () => {
  const list = parseInternalEmails('owner@example.com');
  it('matches a listed address with or without a plus tag', () => {
    expect(isInternalEmail('Owner+smoke@Example.com', list)).toBe(true);
    expect(isInternalEmail('owner@example.com', list)).toBe(true);
  });
  it('does not match other users, empty values or an empty list', () => {
    expect(isInternalEmail('coach@example.com', list)).toBe(false);
    expect(isInternalEmail(null, list)).toBe(false);
    expect(isInternalEmail(undefined, list)).toBe(false);
    expect(isInternalEmail('owner@example.com', [])).toBe(false);
  });
});

const nodeSha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256Hex', () => {
  it('matches the standard test vectors and node:crypto', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const s of ['owner@example.com', 'é💪', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(200)]) {
      expect(sha256Hex(s)).toBe(nodeSha(s));
    }
  });
});

describe('isInternalEmailHash', () => {
  // printf '%s' owner@example.com | shasum -a 256
  const OWNER = 'c8cd3c6427301eaf6665bccacd65ddb614527acc843a15463e3faba57124c351';
  const hashes = parseInternalEmailHashes(` ${OWNER.toUpperCase()} ,, not-a-hash, ${'0'.repeat(63)} `);
  it('keeps only 64-character hex digests, lower-cased', () => {
    expect(hashes).toEqual([OWNER]);
    expect(parseInternalEmailHashes(undefined)).toEqual([]);
  });
  it('matches a listed address with or without a plus tag, ignoring case and spaces', () => {
    expect(isInternalEmailHash('owner@example.com', hashes)).toBe(true);
    expect(isInternalEmailHash(' Owner+smoke@Example.com ', hashes)).toBe(true);
  });
  it('does not match other users, empty values or an empty list', () => {
    expect(isInternalEmailHash('coach@example.com', hashes)).toBe(false);
    expect(isInternalEmailHash(null, hashes)).toBe(false);
    expect(isInternalEmailHash('owner@example.com', [])).toBe(false);
  });
});

describe('isInternalEmail on hostile input', () => {
  it('ignores a +tag and stays fast on a long run of +', () => {
    expect(isInternalEmail('Coach+test@Example.com', ['coach@example.com'])).toBe(true);
    expect(isInternalEmail('a+b+c@x.com', ['a@x.com'])).toBe(true);
    const started = Date.now();
    expect(isInternalEmail(`${'+'.repeat(100_000)}x`, ['a@x.com'])).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

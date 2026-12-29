import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGREEMENT_KINDS,
  AGREEMENT_SOURCES,
  CURRENT_AGREEMENT_VERSIONS,
  JoinAgreement,
} from '../../src/agreements/versions';

const DIR = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(DIR, f), 'utf8'))
  .filter((s) => s.includes('agreement'))
  .join('\n');
/** Every ('kind', 'version') the migrations add, oldest first. */
const added = [...sql.matchAll(/insert into public\.agreement_versions \(kind, version\) values([^;]*);/g)].flatMap((m) =>
  [...m[1]!.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((r) => ({ kind: r[1]!, version: r[2]! })),
);
const checkList = (column: string) =>
  [...sql.match(new RegExp(`${column} text not null check \\(${column} in \\(([^)]*)\\)`))![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);

describe('agreement versions', () => {
  it('names the newest version of every text the database knows', () => {
    const newest = Object.fromEntries(added.map((a) => [a.kind, a.version]));
    expect(newest).toEqual(CURRENT_AGREEMENT_VERSIONS);
  });

  it('has the same kinds and sources as the database', () => {
    expect(checkList('kind')).toEqual([...AGREEMENT_KINDS]);
    expect(checkList('source')).toEqual([...AGREEMENT_SOURCES]);
  });
});

describe('JoinAgreement', () => {
  const { terms, privacy, health_data } = CURRENT_AGREEMENT_VERSIONS;
  const valid = { terms, privacy, health_data };

  it('takes the current versions, and an older one (the database decides which exist)', () => {
    expect(JoinAgreement.parse(valid)).toEqual(valid);
    expect(JoinAgreement.safeParse({ ...valid, terms: '1.0' }).success).toBe(true);
  });

  it.each([
    ['a missing health data tick', { terms, privacy }],
    ['a missing text', { terms, health_data }],
    ['an unknown kind', { ...valid, marketing: 'v1' }],
    ['an empty version', { ...valid, terms: '' }],
    ['a true instead of a version', { ...valid, health_data: true }],
    ['a very long version', { ...valid, terms: 'a'.repeat(41) }],
    ['a list', [terms]],
    ['nothing in it', {}],
    ['null', null],
  ])('refuses %s', (_name, value) => {
    expect(JoinAgreement.safeParse(value).success).toBe(false);
  });
});

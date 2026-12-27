/* global URL */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// public/_headers tells Cloudflare which static files a browser may keep without asking again. A year-long,
// "immutable" answer can't be taken back from a browser that has it, so the file is pinned here line by line: one rule,
// for /_next/static/* only (file names there carry a hash of their content, so a changed file is a new address).
// Widening it (pages, /api, pictures in public/, a second path) must be a deliberate change to this test too.

const file = readFileSync(fileURLToPath(new URL('../public/_headers', import.meta.url)), 'utf8');
/** The rules as Cloudflare reads them: comment lines and blank lines don't count. */
const rules = file.split('\n').filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'));

it('has exactly one rule: the hashed build files are kept for a year and never asked for again', () => {
  expect(rules).toEqual(['/_next/static/*', '  Cache-Control: public, max-age=31536000, immutable']);
});

it('names no other path and sets no other header', () => {
  const paths = rules.filter((line) => !/^\s/.test(line));
  const headers = rules.filter((line) => /^\s/.test(line));
  expect(paths).toEqual(['/_next/static/*']);
  expect(headers).toHaveLength(1);
  expect(file).not.toMatch(/^\s*!/m); // no "remove this header" lines either
});

it('ends with a line break and has no tabs (Cloudflare reads indented lines as headers)', () => {
  expect(file.endsWith('\n')).toBe(true);
  expect(file).not.toContain('\t');
});

#!/usr/bin/env node
// No row counts by HEAD ({ count: 'exact', head: true }): the database's web server closes the connection after a HEAD
// answer without saying so, and the next save sent on it fails with a 502. Count with .select('id', { count: 'exact' }).limit(1).
// ESLint (noHeadCount in eslint.config.mjs) says so in the editor, but only for options written inside the call, and not
// in supabase/functions. This text check covers all code, options kept in a variable included.
// Run from the repo root: node scripts/ci/check-head-counts.mjs [folder ...]. Exit 1 with the places on any finding.
import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const FOLDERS = ['apps', 'packages', 'scripts', 'supabase/functions'];
const SKIP_DIRS = new Set(['node_modules', '.next', '.open-next', '.expo', '.turbo', 'dist', 'ios', 'android', 'test-results', 'playwright-report', '.maestro']);
// The files that write the pattern on purpose: this check and its test.
const SKIP_FILES = /(^|\/)check-head-counts(\.unit\.test)?\.(mjs|ts)$/;

const HEAD_ON = /(?<![\w$.-])(['"]?)head\1\s*:\s*(?:true\b|!0)|\.head\s*=\s*(?:true\b|!0)|\[\s*['"]head['"]\s*\]\s*(?::|=(?!=))\s*(?:true\b|!0)/g;
// `head` in the same small object as `count`, whatever its value: { count, head }, { count: 'exact', head: only }.
const SMALL_OBJECT = /\{[^{}]*\}/g;
const HAS_COUNT = /[{,\s](['"]?)count\1\s*[:,}]/;
const HAS_HEAD = /[{,\s](['"]?)head\1\s*(?::(?!\s*false\b)|[,}])/;

// Strings first, so a comment sign inside one ('image/*', 'a // b') starts nothing. And a comment starts only after a
// space or one of ;{}(), so a string this simple pattern misses (a template over several lines, a path like src/**/*)
// can't blank the code after it either. What it gets wrong nearly always leaves text in, so it finds too much, not too
// little. The exception: an unclosed /* after a space inside a template over several lines can still hide code.
const STRING_OR_COMMENT = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\\n])*`|(?<![^\s;{}(),])(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g;

/** Comments blanked (line numbers kept), so a comment may explain the rule. */
const withoutComments = (text) => text.replace(STRING_OR_COMMENT, (m) => (m[0] === '/' ? m.replace(/[^\n]/g, ' ') : m));

export function headCounts(text) {
  const code = withoutComments(text);
  const at = new Set();
  const add = (i) => at.add(code.slice(0, i).split('\n').length);
  for (const m of code.matchAll(HEAD_ON)) add(m.index);
  for (const m of code.matchAll(SMALL_OBJECT)) if (HAS_COUNT.test(m[0]) && HAS_HEAD.test(m[0])) add(m.index + m[0].search(HAS_HEAD) + 1);
  return [...at].sort((a, b) => a - b);
}

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* files(p);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name) && !SKIP_FILES.test(p.split(path.sep).join('/'))) yield p;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const folders = process.argv.length > 2 ? process.argv.slice(2) : FOLDERS;
  const found = [];
  let read = 0;
  for (const folder of folders)
    for (const f of files(folder)) {
      read++;
      for (const line of headCounts(fs.readFileSync(f, 'utf8'))) found.push(`${f}:${line}`);
    }
  if (read === 0) {
    console.error('check-head-counts: no code files found, so nothing was checked');
    process.exit(1);
  }
  if (found.length > 0) {
    console.error(`Row counts by HEAD can make the next save fail with a 502. Use .select('id', { count: 'exact' }).limit(1):\n  ${found.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`No row counts by HEAD (${read} files).`);
}

import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Destructive-migration lint, run by the deploy workflow (_deploy.yml) on the migrations `supabase db push --dry-run`
// says are pending, before they are applied. It flags statements that can lose or rewrite data that already exists:
// DROP TABLE / COLUMN / SCHEMA / FUNCTION, DROP TYPE / DOMAIN / EXTENSION ... CASCADE, TRUNCATE, DELETE FROM, UPDATE on a table that existed before this file,
// ALTER COLUMN ... TYPE, RENAME, and NOT NULL on an existing column (SET NOT NULL, or ADD COLUMN ... NOT NULL without
// a DEFAULT). Production fails on any finding unless the run has `allow_destructive=true`; staging only warns.
//
// It is a text check, not a SQL parser: comments and string literals are ignored, function and procedure bodies are
// ignored (they don't run when the migration does), and DO blocks are checked (they do run). A finding means "a person
// must read this statement", not "this is wrong".
//
// Run directly: pnpm --filter @caltracker/scripts exec tsx migration-lint.ts [--target production|staging]
//   [--allow-destructive true|false] [--dry-run-output <file>] [migration files...]

export type Rule =
  | 'drop-table'
  | 'drop-schema'
  | 'drop-function'
  | 'drop-column'
  | 'truncate'
  | 'delete-from'
  | 'update-existing-rows'
  | 'alter-column-type'
  | 'rename'
  | 'set-not-null'
  | 'add-not-null-without-default'
  | 'drop-cascade';

/** `block` stops a production deploy (unless allow_destructive); `warn` is shown but never stops it. */
export type Severity = 'block' | 'warn';

export interface Finding {
  file: string;
  line: number;
  rule: Rule;
  severity: Severity;
  message: string;
  statement: string;
}

export interface Statement {
  /** The statement with comments removed and string literal contents blanked (dollar-quoted bodies are kept). */
  text: string;
  /** 1-based line of the statement's first character. */
  line: number;
}

/** Splits SQL into statements on top-level `;`, dropping comments and blanking '…' and "…" contents. */
export function splitStatements(sql: string): Statement[] {
  const out: Statement[] = [];
  let cur = '';
  let curLine = 0;
  let line = 1;
  const push = () => {
    if (cur.trim()) out.push({ text: cur.trim(), line: curLine });
    cur = '';
    curLine = 0;
  };
  const add = (s: string) => {
    if (!curLine && s.trim()) curLine = line;
    cur += s;
  };
  for (let i = 0; i < sql.length; i++) {
    const c = sql.charAt(i);
    if (c === '\n') {
      cur += c;
      line++;
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i + 1 < sql.length && sql[i + 1] !== '\n') i++;
    } else if (c === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
        if (sql[i] === '\n') line++;
        i++;
      }
      i++;
      cur += ' ';
    } else if (c === "'" || c === '"') {
      // Keep the quotes, blank the contents ('' and "" are escaped quotes). Quoted identifiers keep their text.
      // In an E'…' string a backslash escapes the next character (E'it\'s').
      const eString = c === "'" && /[eE]/.test(sql.charAt(i - 1)) && !/[A-Za-z0-9_$]/.test(sql.charAt(i - 2));
      let body = '';
      i++;
      while (i < sql.length) {
        if (eString && sql[i] === '\\') {
          body += sql.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (sql[i] === c && sql[i + 1] === c) {
          body += c + c;
          i += 2;
          continue;
        }
        if (sql[i] === c) break;
        if (sql[i] === '\n') line++;
        body += sql[i];
        i++;
      }
      add(c === '"' ? `"${body}"` : `'${body.replace(/[^\n]/g, ' ')}'`);
    } else if (c === '$') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (!tag) {
        add(c);
        continue;
      }
      const end = sql.indexOf(tag[0], i + tag[0].length);
      const stop = end === -1 ? sql.length : end + tag[0].length;
      const chunk = sql.slice(i, stop);
      add(chunk);
      line += (chunk.match(/\n/g) ?? []).length;
      i = stop - 1;
    } else if (c === ';') {
      push();
    } else {
      add(c);
    }
  }
  push();
  return out;
}

/** Lower-cased, whitespace collapsed, and dollar-quoted bodies replaced by $$ for function/procedure definitions. */
function normalise(text: string): string {
  let s = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^create\s+(or\s+replace\s+)?(function|procedure)\b/.test(s)) {
    s = s.replace(/\$([a-z_][a-z0-9_]*)?\$[\s\S]*?\$\1\$/g, '$$$$');
  }
  return s;
}

/** A capture group, '' when it did not take part in the match. */
const grp = (m: RegExpMatchArray, i: number): string => m[i] ?? '';

/** `public."Foo"` -> `foo`. */
function tableName(raw: string): string {
  return raw.replace(/"/g, '').replace(/^public\./, '').toLowerCase();
}

/** Splits on commas outside parentheses. */
function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const IDENT = String.raw`("[^"]+"|[a-z_][a-z0-9_$]*)`;
const QUALIFIED = String.raw`((?:"[^"]+"|[a-z_][a-z0-9_$]*)(?:\.(?:"[^"]+"|[a-z_][a-z0-9_$]*))?)`;
const NOT_A_COLUMN = new Set(['constraint', 'default', 'not', 'identity', 'expression']);
const ADD_NOT_A_COLUMN = new Set(['constraint', 'primary', 'unique', 'foreign', 'check', 'exclude']);

/** Tables a migration creates (`create table`, with or without `if not exists`). */
export function tablesCreated(sql: string): Set<string> {
  const created = new Set<string>();
  // Most of the migrations' 9 MB is seed data. A file without both words can't create a table, so it isn't read letter by letter.
  if (!/create/i.test(sql) || !/table/i.test(sql)) return created;
  for (const st of splitStatements(sql)) {
    for (const m of normalise(st.text).matchAll(new RegExp(String.raw`\bcreate\s+(?:(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?${QUALIFIED}`, 'g'))) {
      created.add(tableName(grp(m, 1)));
    }
  }
  return created;
}

/**
 * `existingTables`: tables created by earlier migrations. A table counts as new (no rows yet, so UPDATE / NOT NULL on
 * it is harmless) only when this file creates it AND no earlier migration did: `create table if not exists` on an
 * existing table is a no-op, and its rows are real.
 */
export function lintMigration(sql: string, file = 'migration.sql', existingTables: ReadonlySet<string> = new Set()): Finding[] {
  const statements = splitStatements(sql).map((st) => ({ ...st, norm: normalise(st.text) }));
  const created = new Set([...tablesCreated(sql)].filter((t) => !existingTables.has(t)));
  const findings: Finding[] = [];
  const flag = (st: Statement, rule: Rule, message: string, severity: Severity = 'block') =>
    findings.push({ file, line: st.line, rule, severity, message, statement: st.text.replace(/\s+/g, ' ').slice(0, 200) });

  statements.forEach((st, idx) => {
    const s = st.norm;
    if (/\bdrop\s+table\b/.test(s)) flag(st, 'drop-table', 'DROP TABLE deletes the table and every row in it.');
    if (/\bdrop\s+schema\b/.test(s)) flag(st, 'drop-schema', 'DROP SCHEMA deletes everything in the schema.');
    const fn = new RegExp(String.raw`\bdrop\s+(function|procedure)\s+(?:if\s+exists\s+)?${QUALIFIED}`).exec(s);
    if (fn) {
      const name = grp(fn, 2).replace(/"/g, '');
      const recreated = statements
        .slice(idx + 1)
        .some((later) => new RegExp(String.raw`^create\s+(?:or\s+replace\s+)?${grp(fn, 1)}\s+"?${escapeRegExp(name)}"?\s*\(`).test(later.norm));
      flag(
        st,
        'drop-function',
        `DROP ${grp(fn, 1).toUpperCase()} ${name}${recreated ? ' (re-created later in this file: check the new one means the same to old callers)' : ' (callers still running old code will fail)'}.`,
        // Dropped and re-created in the same file (a signature change): a warning to read, not a stop.
        recreated ? 'warn' : 'block',
      );
    }
    const cascade = /\bdrop\s+(type|domain|extension)\b.*\bcascade\b/.exec(s);
    if (cascade) flag(st, 'drop-cascade', `DROP ${grp(cascade, 1).toUpperCase()} … CASCADE also drops every column, function and object that uses it.`);
    // Not the privilege (`revoke truncate, …`, `grant … truncate on`) or the trigger event (`before truncate on`).
    if (/(?<!\b(?:grant|revoke|before|after|or) )\btruncate\b(?!\s*(?:,|on\b|\)))/.test(s)) flag(st, 'truncate', 'TRUNCATE deletes every row.');
    if (/\bdelete\s+from\b/.test(s)) flag(st, 'delete-from', 'DELETE FROM removes existing rows.');
    for (const m of s.matchAll(new RegExp(String.raw`(?<!\bdo )\bupdate\s+(?:only\s+)?${QUALIFIED}(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?\s+set\b`, 'g'))) {
      const t = tableName(grp(m, 1));
      if (!created.has(t)) flag(st, 'update-existing-rows', `UPDATE ${t} changes rows that existed before this migration (only tables created in the same file are exempt).`);
    }
    if (/^alter\s/.test(s) && /\brename\b/.test(s)) flag(st, 'rename', 'RENAME breaks code (and old iPhone builds) that still use the old name.');

    const alter = new RegExp(String.raw`^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${QUALIFIED}\s+(.*)$`).exec(s);
    if (!alter) return;
    const table = tableName(grp(alter, 1));
    const isNew = created.has(table);
    for (const action of splitTopLevel(grp(alter, 2))) {
      const drop = new RegExp(String.raw`^drop\s+(?:column\s+)?(?:if\s+exists\s+)?${IDENT}`).exec(action);
      if (drop && !NOT_A_COLUMN.has(grp(drop, 1))) {
        flag(st, 'drop-column', `DROP COLUMN ${table}.${grp(drop, 1).replace(/"/g, '')} deletes that column's data.`);
      }
      const type = new RegExp(String.raw`^alter\s+(?:column\s+)?${IDENT}\s+(?:set\s+data\s+)?type\b`).exec(action);
      if (type) flag(st, 'alter-column-type', `ALTER COLUMN ${table}.${grp(type, 1).replace(/"/g, '')} TYPE rewrites existing values (and the table).`);
      if (isNew) continue;
      const notNull = new RegExp(String.raw`^alter\s+(?:column\s+)?${IDENT}\s+set\s+not\s+null\b`).exec(action);
      if (notNull) flag(st, 'set-not-null', `SET NOT NULL on the existing column ${table}.${grp(notNull, 1).replace(/"/g, '')}: fails on existing NULLs and breaks old code that leaves it empty.`);
      const add = new RegExp(String.raw`^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?${IDENT}\s+(.*)$`).exec(action);
      if (add && !ADD_NOT_A_COLUMN.has(grp(add, 1)) && /\bnot\s+null\b/.test(grp(add, 2)) && !/\b(default|generated)\b/.test(grp(add, 2))) {
        flag(st, 'add-not-null-without-default', `ADD COLUMN ${table}.${grp(add, 1).replace(/"/g, '')} NOT NULL without a DEFAULT on an existing table: fails if it has rows, and old code can't insert.`);
      }
    }
  });
  return findings;
}

/**
 * Migrations up to this version are already applied on hosted databases and may not be edited (a few of them set
 * pg_trgm settings in SET clauses and got through); `extensionGucSets` must find nothing in any later one.
 */
export const HOSTED_GUC_RULE_AFTER = '20261230100200';

/**
 * `SET a.b = …` clauses of CREATE FUNCTION / PROCEDURE and ALTER FUNCTION / PROCEDURE: a dotted name is an extension or
 * placeholder setting (pg_trgm.similarity_threshold …). Hosted Supabase refuses it ("permission denied to set
 * parameter") unless the extension's library happens to be loaded in that session; local Postgres runs as superuser and
 * allows it. Use `perform set_config(name, value, true)` inside the body instead. Core settings (search_path,
 * enable_seqscan …) are fine.
 */
export function extensionGucSets(sql: string): { line: number; guc: string }[] {
  if (!/\bset\s+"?[a-z_][a-z0-9_$]*"?\s*\.\s*"?[a-z_]/i.test(sql)) return [];
  const out: { line: number; guc: string }[] = [];
  for (const st of splitStatements(sql)) {
    const s = normalise(st.text);
    if (!/^(create\s+(or\s+replace\s+)?|alter\s+)(function|procedure)\b/.test(s)) continue;
    for (const m of s.matchAll(/\bset\s+("?[a-z_][a-z0-9_$]*"?\s*\.\s*"?[a-z_][a-z0-9_$]*"?)/g)) {
      out.push({ line: st.line, guc: grp(m, 1).replace(/["\s]/g, '') });
    }
  }
  return out;
}

/** Migration file names from `supabase db push --dry-run` output, in order, without duplicates (same pattern as _deploy.yml). */
export function pendingFromDryRun(output: string): string[] {
  return [...new Set([...output.matchAll(/\b(\d{8,}_[A-Za-z0-9_-]*\.sql)\b/g)].map((m) => grp(m, 1)))];
}

/** Fail closed: why this dry-run output can't be trusted, or null (same rules as the dry-run step in _deploy.yml). */
export function dryRunProblem(output: string): string | null {
  const pending = pendingFromDryRun(output);
  if (pending.length === 0 && !/Remote database is up to date|No pending migrations/i.test(output)) {
    return 'The dry run listed no migrations but did not say the database is up to date, so its output was not understood.';
  }
  if (pending.length > 0 && !/Would push these migrations/i.test(output)) {
    return 'The dry run named migration files but not under "Would push these migrations", so its output was not understood.';
  }
  return null;
}

const createdByFile = new Map<string, Set<string>>();

/** `tablesCreated` of a file on disk, worked out once per run: every pending migration asks about all the ones before it. */
function tablesCreatedIn(path: string): Set<string> {
  let created = createdByFile.get(path);
  if (!created) {
    created = tablesCreated(readFileSync(path, 'utf8'));
    createdByFile.set(path, created);
  }
  return created;
}

/** Tables created by the migrations in `dir` that sort before `file` (applied before it). */
export function tablesBefore(dir: string, file: string): Set<string> {
  const earlier = readdirSync(dir).filter((f) => f.endsWith('.sql') && f < basename(file)).sort();
  return new Set(earlier.flatMap((f) => [...tablesCreatedIn(join(dir, f))]));
}

/** Whether the deploy must stop: production stops on any finding unless allow_destructive; staging never does. */
export function mustFail(target: string, allowDestructive: boolean, findings: Finding[]): boolean {
  return target === 'production' && !allowDestructive && findings.some((f) => f.severity === 'block');
}

/** Escapes every RegExp metacharacter (backslash included) so a name matches literally. */
function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/** Escapes backslashes first, then pipes, so a message can't break out of its Markdown table cell. */
function escapeTableCell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

export function summaryMarkdown(target: string, allowDestructive: boolean, files: string[], findings: Finding[]): string {
  const lines = ['### Destructive-migration lint', ''];
  if (files.length === 0) return [...lines, 'No pending migrations.', ''].join('\n');
  lines.push(`Checked ${files.length} pending migration(s): ${files.map((f) => `\`${f}\``).join(', ')}.`, '');
  if (findings.length === 0) return [...lines, 'No destructive statements found.', ''].join('\n');
  lines.push('| File | Line | Severity | Rule | Why | Statement |', '| --- | --- | --- | --- | --- | --- |');
  for (const f of findings) {
    lines.push(`| \`${f.file}\` | ${f.line} | ${f.severity} | ${f.rule} | ${escapeTableCell(f.message)} | \`${f.statement.replace(/[|`]/g, ' ')}\` |`);
  }
  lines.push('');
  if (!findings.some((f) => f.severity === 'block')) {
    lines.push('Warnings only: read each statement; none of them stops the deploy.');
  } else if (mustFail(target, allowDestructive, findings)) {
    lines.push('**Production deploy stopped.** Read every statement above. If losing or rewriting this data is intended (and the backup is fresh), re-run Deploy production with `allow_destructive` ticked.');
  } else if (target === 'production') {
    lines.push('**ESCALATION: `allow_destructive=true`** — these statements run on production in this deploy.');
  } else {
    lines.push(`Warning only on ${target}. Production will refuse these unless \`allow_destructive\` is ticked.`);
  }
  return [...lines, ''].join('\n');
}

function main(argv: string[]): number {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const migrationsDir = join(root, 'supabase', 'migrations');
  let target = 'local';
  let allow = false;
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a === '--target') target = argv[++i] ?? '';
    else if (a === '--allow-destructive') allow = argv[++i] === 'true';
    else if (a === '--dry-run-output') {
      const output = readFileSync(argv[++i] ?? '', 'utf8');
      const problem = dryRunProblem(output);
      if (problem) {
        console.error(`::error::${problem}`);
        return 1;
      }
      for (const n of pendingFromDryRun(output)) {
        const p = join(migrationsDir, n);
        if (!existsSync(p)) {
          console.error(`::error::The dry run lists ${n}, which is not in supabase/migrations.`);
          return 1;
        }
        files.push(p);
      }
    } else files.push(a);
  }
  const findings = files.flatMap((f) => lintMigration(readFileSync(f, 'utf8'), basename(f), tablesBefore(dirname(f), f)));
  const stops = target === 'local' || mustFail(target, allow, findings);
  for (const f of findings) {
    const level = stops && f.severity === 'block' ? 'error' : 'warning';
    console.log(`::${level} file=supabase/migrations/${f.file},line=${f.line}::${f.rule}: ${f.message}`);
  }
  const summary = summaryMarkdown(target, allow, files.map((f) => basename(f)), findings);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  else console.log(summary);
  if (target === 'local') return findings.some((f) => f.severity === 'block') ? 1 : 0;
  return mustFail(target, allow, findings) ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}

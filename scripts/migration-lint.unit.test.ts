import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dryRunProblem, extensionGucSets, HOSTED_GUC_RULE_AFTER, lintMigration, mustFail, pendingFromDryRun, splitStatements, summaryMarkdown, tablesBefore, tablesCreated } from './migration-lint';

const rules = (sql: string) => lintMigration(sql).map((f) => f.rule);

describe('migration lint: destructive statements', () => {
  it('flags DROP TABLE / SCHEMA / FUNCTION / PROCEDURE', () => {
    expect(rules('drop table public.old_things;')).toEqual(['drop-table']);
    expect(rules('DROP TABLE IF EXISTS a, b CASCADE;')).toEqual(['drop-table']);
    expect(rules('drop schema legacy cascade;')).toEqual(['drop-schema']);
    expect(rules('drop function if exists public.f(uuid);')).toEqual(['drop-function']);
    expect(rules('drop procedure p();')).toEqual(['drop-function']);
  });

  it('matches a re-created function name literally (regex metacharacters escaped)', () => {
    const [f] = lintMigration('drop function public."f*x"(uuid);\ncreate function public.fffx(uuid) returns void language sql as $$ select 1 $$;');
    expect(f?.message).not.toMatch(/re-created later/);
  });

  it('says when a dropped function is re-created in the same file (still flagged)', () => {
    const [f] = lintMigration('drop function public.f(uuid);\ncreate or replace function public.f(uuid, int) returns void language sql as $$ select 1 $$;');
    expect(f?.rule).toBe('drop-function');
    expect(f?.message).toMatch(/re-created later/);
  });

  it('flags DROP COLUMN, with or without the COLUMN keyword, but not constraints, defaults or NOT NULL', () => {
    expect(rules('alter table profiles drop column full_name;')).toEqual(['drop-column']);
    expect(rules('alter table profiles drop column if exists full_name;')).toEqual(['drop-column']);
    expect(rules('alter table profiles drop full_name;')).toEqual(['drop-column']);
    expect(rules('alter table profiles add column x int, drop column y;')).toEqual(['drop-column']);
    expect(rules('alter table profiles drop constraint profiles_x_check;')).toEqual([]);
    expect(rules('alter table profiles alter column x drop default, alter column y drop not null;')).toEqual([]);
  });

  it('flags TRUNCATE and DELETE FROM, but not the TRUNCATE privilege or trigger event', () => {
    expect(rules('truncate table public.audit;')).toEqual(['truncate']);
    expect(rules('TRUNCATE public.audit RESTART IDENTITY;')).toEqual(['truncate']);
    expect(rules('delete from public.sessions where created_at < now();')).toEqual(['delete-from']);
    expect(rules('revoke truncate, references on all tables in schema public from anon;')).toEqual([]);
    expect(rules('grant select, truncate on public.t to service_role;')).toEqual([]);
    expect(rules('create trigger t before truncate on public.audit for each statement execute function f();')).toEqual([]);
  });

  it('flags UPDATE on existing tables, not on a table created in the same file or an upsert', () => {
    expect(rules('update public.profiles set first_name = full_name;')).toEqual(['update-existing-rows']);
    expect(rules('update profiles p set x = 1 where p.id = 1;')).toEqual(['update-existing-rows']);
    expect(rules('create table public.new_t (id int, x int);\nupdate public.new_t set x = 1;')).toEqual([]);
    expect(rules('insert into t (id) values (1) on conflict (id) do update set id = excluded.id;')).toEqual([]);
    expect(rules('create trigger t before update on public.profiles for each row execute function f();')).toEqual([]);
  });

  it('flags ALTER COLUMN TYPE and RENAME', () => {
    expect(rules('alter table t alter column x type bigint;')).toEqual(['alter-column-type']);
    expect(rules('alter table t alter column x set data type text using x::text;')).toEqual(['alter-column-type']);
    expect(rules('alter table t alter x type text;')).toEqual(['alter-column-type']);
    expect(rules('alter table t rename column a to b;')).toEqual(['rename']);
    expect(rules('alter table t rename to u;')).toEqual(['rename']);
    expect(rules('alter function private.f(jsonb) rename to g;')).toEqual(['rename']);
  });

  it('flags NOT NULL added to existing columns without a default', () => {
    expect(rules('alter table t alter column x set not null;')).toEqual(['set-not-null']);
    expect(rules('alter table t add column x int not null;')).toEqual(['add-not-null-without-default']);
    expect(rules('alter table t add column if not exists x numeric(5,2) not null, add column y int;')).toEqual(['add-not-null-without-default']);
    expect(rules('alter table t add column x int not null default 0;')).toEqual([]);
    expect(rules('alter table t add column x int generated always as (1) stored not null;')).toEqual([]);
    expect(rules('alter table t add column x int;')).toEqual([]);
    expect(rules('alter table t add constraint c check (x is not null);')).toEqual([]);
    // A table created in the same file has no rows yet.
    expect(rules('create table t (id int);\nalter table t add column x int not null;\nalter table t alter column id set not null;')).toEqual([]);
  });
});

describe('migration lint: review fixes', () => {
  it('a function dropped and re-created in the same file is a warning, not a stop', () => {
    const [f] = lintMigration('drop function public.f(uuid);\ncreate function public.f(uuid, int) returns void language sql as $$ select 1 $$;');
    expect(f?.severity).toBe('warn');
    expect(mustFail('production', false, f ? [f] : [])).toBe(false);
    expect(lintMigration('drop function public.f(uuid);')[0]?.severity).toBe('block');
  });

  it('flags DROP TYPE / DOMAIN / EXTENSION … CASCADE, not without CASCADE', () => {
    expect(rules('drop type public.mood cascade;')).toEqual(['drop-cascade']);
    expect(rules('drop domain if exists email_t cascade;')).toEqual(['drop-cascade']);
    expect(rules('drop extension pg_trgm cascade;')).toEqual(['drop-cascade']);
    expect(rules('drop type public.mood;')).toEqual([]);
  });

  it("keeps E-strings with \\' escapes in sync", () => {
    expect(rules("select E'it\\'s; drop table x'; select 1;")).toEqual([]);
    expect(rules("select E'a\\\\'; drop table t;")).toEqual(['drop-table']);
    expect(rules("select 'it''s'; drop table t;")).toEqual(['drop-table']);
  });

  it('create table if not exists on a table from an earlier migration does not make its rows new', () => {
    const sql = 'create table if not exists public.profiles (id uuid);\nupdate public.profiles set x = 1;\nalter table profiles alter column x set not null;';
    expect(rules(sql)).toEqual([]);
    expect(lintMigration(sql, 'm.sql', new Set(['profiles'])).map((f) => f.rule)).toEqual(['update-existing-rows', 'set-not-null']);
    expect(tablesCreated('create table if not exists public."Notes" (id int); create table b (id int);')).toEqual(new Set(['notes', 'b']));
  });

  it('finds a created table however the words are written, and none in seed data', () => {
    expect(tablesCreated('CREATE /* why */\n  Table\tpublic.Notes (id int);')).toEqual(new Set(['notes']));
    expect(tablesCreated("insert into foods (name) values ('Table salt');")).toEqual(new Set());
    expect(tablesCreated("insert into foods (name) values ('Create a table; create table x (id int)');")).toEqual(new Set());
  });

  it('fails closed on dry-run output it does not understand', () => {
    expect(dryRunProblem('Remote database is up to date.')).toBeNull();
    expect(dryRunProblem('Would push these migrations:\n • 20261201000000_x.sql')).toBeNull();
    expect(dryRunProblem('Connecting to remote database...')).toMatch(/not understood/);
    expect(dryRunProblem('')).toMatch(/not understood/);
    expect(dryRunProblem('Skipping 20261201000000_x.sql')).toMatch(/not understood/);
  });

  it('knows the tables of the earlier repo migrations', () => {
    const dir = join(__dirname, '..', 'supabase', 'migrations');
    expect(tablesBefore(dir, '99999999999999_next.sql').has('profiles')).toBe(true);
    expect(tablesBefore(dir, '00000000000000_first.sql').size).toBe(0);
  });
});

describe('migration lint: what it ignores', () => {
  it('ignores comments and string literals', () => {
    expect(rules("-- drop table x;\n/* truncate y; */ comment on table t is 'we will drop table t; delete from t';")).toEqual([]);
  });

  it('ignores function bodies, but checks DO blocks (they run during the migration)', () => {
    const fn = `create or replace function public.purge() returns void language plpgsql as $fn$
      begin delete from public.sessions; update public.profiles set x = 1; end; $fn$;`;
    expect(rules(fn)).toEqual([]);
    expect(rules('do $$ begin delete from public.sessions; update public.profiles set x = 1; end $$;')).toEqual(['delete-from', 'update-existing-rows']);
  });

  it('passes an ordinary additive migration', () => {
    const sql = `create table public.notes (id uuid primary key, body text not null);
      alter table public.notes enable row level security;
      create policy notes_select on public.notes for select using (true);
      alter table public.profiles add column nickname text;
      create index notes_body on public.notes (body);`;
    expect(lintMigration(sql)).toEqual([]);
  });

  it('reports the line of each statement', () => {
    const [f] = lintMigration('create table a (id int);\n\n-- note\ndrop table b;', 'x.sql');
    expect(f).toMatchObject({ file: 'x.sql', line: 4, rule: 'drop-table' });
  });

  it('splits on top-level semicolons only', () => {
    expect(splitStatements("select ';'; do $$ begin perform 1; end $$; select 2").map((s) => s.line)).toEqual([1, 1, 1]);
    expect(splitStatements("select ';'; do $$ begin perform 1; end $$; select 2")).toHaveLength(3);
  });
});

describe('migration lint: deploy decisions', () => {
  const finding = lintMigration('drop table t;');

  it('reads the pending migrations from the dry-run output', () => {
    const out = `DRY RUN: migrations will *not* be pushed to the database.
Connecting to remote database...
Would push these migrations:
 • 20261130200000_admin_billing_reads.sql
 • 20261201000000_next.sql
Finished supabase db push.`;
    expect(pendingFromDryRun(out)).toEqual(['20261130200000_admin_billing_reads.sql', '20261201000000_next.sql']);
    expect(pendingFromDryRun('Remote database is up to date.')).toEqual([]);
  });

  it('fails production unless allow_destructive; staging only warns', () => {
    expect(mustFail('production', false, finding)).toBe(true);
    expect(mustFail('production', true, finding)).toBe(false);
    expect(mustFail('staging', false, finding)).toBe(false);
    expect(mustFail('production', false, [])).toBe(false);
  });

  it('writes a summary that says what happens next', () => {
    expect(summaryMarkdown('production', false, [], [])).toMatch(/No pending migrations/);
    expect(summaryMarkdown('production', false, ['a.sql'], finding)).toMatch(/Production deploy stopped/);
    expect(summaryMarkdown('production', true, ['a.sql'], finding)).toMatch(/ESCALATION/);
    expect(summaryMarkdown('staging', false, ['a.sql'], finding)).toMatch(/Warning only/);
  });

  it('escapes backslashes and pipes in the Why cell so a message stays in its table cell', () => {
    const [f] = finding;
    const md = summaryMarkdown('staging', false, ['a.sql'], [{ ...f!, message: String.raw`a\|b|c` }]);
    expect(md).toContain(String.raw`a\\\|b\|c`);
  });
});

describe('hosted Postgres: function SET of an extension setting', () => {
  it('flags a dotted (extension or placeholder) setting in CREATE / ALTER FUNCTION SET', () => {
    const sql = [
      "create or replace function public.f(p text) returns int language plpgsql security definer set search_path = ''",
      "set pg_trgm.similarity_threshold = '0.29'",
      'set enable_seqscan = off',
      'as $$ begin return 1; end; $$;',
      "alter function public.g() set pg_trgm.word_similarity_threshold to '0.4';",
    ].join('\n');
    expect(extensionGucSets(sql)).toEqual([
      { line: 1, guc: 'pg_trgm.similarity_threshold' },
      { line: 5, guc: 'pg_trgm.word_similarity_threshold' },
    ]);
  });

  it('allows core settings in SET clauses, set_config in the body and top-level SET LOCAL', () => {
    const sql = [
      "set local lock_timeout = '5s';",
      "create function public.f() returns void language plpgsql set search_path = '' set plan_cache_mode = 'force_custom_plan'",
      "as $$ begin perform set_config('pg_trgm.similarity_threshold', '0.29', true); set local pg_trgm.x = 1; end; $$;",
      "-- set pg_trgm.similarity_threshold = '0.3' in a comment",
    ].join('\n');
    expect(extensionGucSets(sql)).toEqual([]);
  });

  it('no migration after the applied ones sets an extension setting on a function (hosted Supabase refuses it)', () => {
    const dir = join(__dirname, '..', 'supabase', 'migrations');
    const found = readdirSync(dir)
      .filter((f) => f.endsWith('.sql') && f.split('_')[0]! > HOSTED_GUC_RULE_AFTER)
      .flatMap((f) => extensionGucSets(readFileSync(join(dir, f), 'utf8')).map((x) => `${f}:${x.line} ${x.guc}`));
    expect(found).toEqual([]);
  });
});

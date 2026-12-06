import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Builds throwaway git repos and runs scripts/review-record-eval.sh against them, the way
// .github/workflows/review-record.yml does (base branch at refs/heads/main, PR commits as plain objects).
const script = join(__dirname, 'review-record-eval.sh');
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

let dir: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
const write = (files: Record<string, string>) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
};
const commit = (files: Record<string, string>, msg = 'c') => {
  write(files);
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', msg);
  return git('rev-parse', 'HEAD');
};
/** Merge main into the PR branch; `edit` adds hand edits to the merge commit. */
const updateFromMain = (edit?: Record<string, string>) => {
  git('checkout', '-q', 'pr');
  git('merge', '-q', '--no-edit', '--no-ff', 'main');
  if (edit) {
    write(edit);
    git('add', '-A');
    git('commit', '-q', '--amend', '--no-edit');
  }
  return git('rev-parse', 'HEAD');
};
const onMain = (files: Record<string, string>) => {
  git('checkout', '-q', 'main');
  return commit(files, 'main');
};
const onPr = (files: Record<string, string>) => {
  git('checkout', '-q', 'pr');
  return commit(files, 'pr');
};
const run = (head: string, records: string[], prBase = 'main') => {
  writeFileSync(join(dir, '.records'), records.map((r) => `${r}\n`).join(''));
  return execFileSync('bash', [script, head, prBase, join(dir, '.records')], {
    cwd: dir,
    env: { ...env, MAIN_REF: 'refs/heads/main' },
    encoding: 'utf8',
  }).trim();
};
const rec = (sha: string, verdict = 'approve', scope = 'full') => `${sha} ${scope} ${verdict} fable`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rr-eval-'));
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, '.git', 'info', 'exclude'), '.records\n');
  commit({ 'a.txt': '1\n2\n3\n4\n5\n6\n7\n8\n', 'b.txt': 'b\n' }, 'root');
  git('checkout', '-q', '-b', 'pr');
  git('checkout', '-q', 'main');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('review-record-eval.sh', () => {
  it('approves a head with its own approve record', () => {
    const h = onPr({ 'c.txt': 'c\n' });
    expect(run(h, [rec(h)])).toMatch(/^success Newest record: approve by fable/);
  });

  it('fails with no records, and with fix-first as the newest record', () => {
    const h = onPr({ 'c.txt': 'c\n' });
    expect(run(h, [])).toMatch(/^failure No Review-Record comment yet/);
    expect(run(h, [rec(h), rec(h, 'fix-first')])).toMatch(/^failure Newest record: fix-first/);
  });

  it('carries an approval over a clean update from main', () => {
    const approved = onPr({ 'a.txt': '1\n2\n3\n4\n5\n6\n7\nPR\n' });
    onMain({ 'a.txt': 'MAIN\n2\n3\n4\n5\n6\n7\n8\n' });
    const merged = updateFromMain();
    expect(run(merged, [rec(approved)])).toMatch(/^success Carried over 1 clean update/);
  });

  it('carries over two updates in a row', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    onMain({ 'd.txt': 'd\n' });
    updateFromMain();
    onMain({ 'e.txt': 'e\n' });
    const merged = updateFromMain();
    expect(run(merged, [rec(approved)])).toMatch(/^success Carried over 2 clean update/);
  });

  it('does not carry a fix-first record', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain();
    expect(run(merged, [rec(approved), rec(approved, 'fix-first')])).toMatch(/^failure Newest record: fix-first/);
  });

  it('does not carry a merge with hand edits', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain({ 'c.txt': 'sneaky\n' });
    expect(run(merged, [rec(approved)])).toMatch(/^failure No Review-Record for head .*hand edits/);
  });

  it('does not carry a conflict resolution', () => {
    const approved = onPr({ 'b.txt': 'pr\n' });
    onMain({ 'b.txt': 'main\n' });
    git('checkout', '-q', 'pr');
    expect(() => git('merge', '-q', '--no-edit', 'main')).toThrow();
    write({ 'b.txt': 'pr\n' });
    git('add', '-A');
    git('commit', '-q', '--no-edit');
    expect(run(git('rev-parse', 'HEAD'), [rec(approved)])).toMatch(/conflicts/);
  });

  it('does not carry a merge whose second parent is not on main', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    git('checkout', '-q', '-b', 'side', 'main');
    commit({ 'd.txt': 'd\n' }, 'side');
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--no-edit', '--no-ff', 'side');
    expect(run(git('rev-parse', 'HEAD'), [rec(approved)])).toMatch(/not on main/);
  });

  it('fails any PR whose base is not main, so a base swap cannot carry in another branch', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    git('checkout', '-q', '-b', 'foo', 'main');
    commit({ 'supabase/migrations/9_evil.sql': 'drop table x;\n' }, 'unreviewed');
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--no-edit', '--no-ff', 'foo');
    const merged = git('rev-parse', 'HEAD');
    // Against main (where the check always looks) the second parent is not on main.
    expect(run(merged, [rec(approved)])).toMatch(/^failure .*not on main/);
    // With the PR retargeted at foo, nothing is evaluated at all, and the exact head's own record does not help.
    expect(run(merged, [rec(approved)], 'foo')).toMatch(/^failure PR base is foo, not main/);
    expect(run(merged, [rec(merged)], 'foo')).toMatch(/^failure PR base is foo, not main/);
  });

  it('does not carry an octopus merge (more than two parents)', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    const sides = ['s1', 's2'].map((name) => {
      git('checkout', '-q', '-b', name, 'main');
      return commit({ [`${name}.txt`]: `${name}\n` }, name);
    });
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-edit', '--no-ff', 's1', 's2'); // both extra parents are on main
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--no-edit', '--no-ff', ...sides);
    const octopus = git('rev-parse', 'HEAD');
    expect(git('rev-list', '--no-walk', '--parents', octopus).split(' ')).toHaveLength(4);
    expect(run(octopus, [rec(approved)])).toMatch(/^failure .*not a two-parent merge/);
  });

  it('does not carry an ordinary commit on top of an approved head', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    const next = onPr({ 'c.txt': 'changed\n' });
    expect(run(next, [rec(approved)])).toMatch(/^failure No Review-Record for head .*not a two-parent merge/);
  });

  it('does not carry an update that adds a risky path', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain({ 'supabase/migrations/1_x.sql': 'select 1;\n' });
    // Hand edits already block it; the risky-path rule is the second line of defence.
    expect(run(merged, [rec(approved)])).toMatch(/^failure/);
  });

  it('still needs a full or security record for a risky PR, which an ancestor can give', () => {
    const risky = onPr({ 'supabase/migrations/1_x.sql': 'select 1;\n' });
    expect(run(risky, [rec(risky, 'approve', 'scoped')])).toMatch(/^failure Risky path \(supabase\/migrations/);
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain();
    expect(run(merged, [rec(risky)])).toMatch(/^success Carried over 1/);
    expect(run(merged, [rec(risky, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
  });

  it('ignores .gitattributes from the PR when re-merging (a union driver cannot hide a conflict)', () => {
    const approved = onPr({ '.gitattributes': 'b.txt merge=union\n', 'b.txt': 'pr\n' });
    onMain({ 'b.txt': 'main\n' });
    const merged = updateFromMain(); // git merge here honours the union attribute, so it "merges cleanly"
    expect(run(merged, [rec(approved)])).toMatch(/^failure .*conflicts/);
  });

  it('fails closed on a head that was never fetched', () => {
    expect(run('0'.repeat(40), [])).toMatch(/^failure Could not verify/);
  });
});

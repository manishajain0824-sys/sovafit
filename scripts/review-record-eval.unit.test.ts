import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

// The starting repo (one commit, branches main and pr) is made once; every test gets its own copy.
let sample: string;
beforeAll(() => {
  sample = dir = mkdtempSync(join(tmpdir(), 'rr-eval-sample-'));
  git('init', '-q', '--template=', '-b', 'main');
  mkdirSync(join(dir, '.git', 'info'), { recursive: true });
  git('config', 'maintenance.auto', 'false'); // no clean-up process after every commit and merge
  writeFileSync(join(dir, '.git', 'info', 'exclude'), '.records\n');
  commit({ 'a.txt': '1\n2\n3\n4\n5\n6\n7\n8\n', 'b.txt': 'b\n' }, 'root');
  git('checkout', '-q', '-b', 'pr');
  git('checkout', '-q', 'main');
});
afterAll(() => rmSync(sample, { recursive: true, force: true }));
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rr-eval-'));
  cpSync(sample, dir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('review-record-eval.sh', () => {
  it('approves a head with its own approve record', () => {
    const h = onPr({ 'c.txt': 'c\n' });
    expect(run(h, [rec(h)])).toMatch(/^success Newest record: approve by fable/);
  });

  it('fails with no records, and with fix-first as the newest record', () => {
    const h = onPr({ 'c.txt': 'c\n' });
    expect(run(h, [])).toMatch(/^pending Waiting for a Review-Record: none yet/);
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
    expect(run(merged, [rec(approved)])).toMatch(/^pending Waiting for a Review-Record for head .*hand edits/);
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
    expect(run(merged, [rec(approved)])).toMatch(/^pending .*not on main/);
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
    expect(run(octopus, [rec(approved)])).toMatch(/^pending .*not a two-parent merge/);
  });

  it('does not carry an ordinary commit on top of an approved head', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    const next = onPr({ 'c.txt': 'changed\n' });
    expect(run(next, [rec(approved)])).toMatch(/^pending Waiting for a Review-Record for head .*not a two-parent merge/);
  });

  it('does not carry an update that adds a risky path', () => {
    const approved = onPr({ 'c.txt': 'c\n' });
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain({ 'supabase/migrations/1_x.sql': 'select 1;\n' });
    // Hand edits already block it; the risky-path rule is the second line of defence.
    expect(run(merged, [rec(approved)])).toMatch(/^pending/);
  });

  it('still needs a full or security record for a risky PR, which an ancestor can give', () => {
    const risky = onPr({ 'supabase/migrations/1_x.sql': 'select 1;\n' });
    expect(run(risky, [rec(risky, 'approve', 'scoped')])).toMatch(/^failure Risky path \(supabase\/migrations/);
    onMain({ 'd.txt': 'd\n' });
    const merged = updateFromMain();
    expect(run(merged, [rec(risky)])).toMatch(/^success Carried over 1/);
    expect(run(merged, [rec(risky, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
  });

  it('treats sign-in files as risky (a scoped record is not enough), but not workout "session" files (#660 review)', () => {
    const signIn = [
      'apps/web/src/proxy.ts',
      'apps/admin/src/lib/supabase/keys.ts',
      'apps/mobile/src/lib/supabase.ts',
      'apps/mobile/src/lib/secure-storage.ts',
      'apps/mobile/src/lib/device-secret.ts',
      'apps/mobile/src/lib/sign-out.ts',
      'apps/mobile/src/lib/reset-link.ts',
      'apps/mobile/src/lib/confirm-link.ts',
      'apps/admin/src/app/sign-in/actions.ts',
      'apps/admin/src/app/set-up-two-step/page.tsx',
      'apps/admin/src/lib/admin-security/store.ts',
      'apps/web/src/lib/coach-security/tokens.ts',
      'apps/web/src/lib/coach-gate/gate.ts',
      'apps/web/src/worker/cookies.ts',
    ];
    for (const path of signIn) {
      git('checkout', '-q', 'main');
      git('checkout', '-q', '-B', 'pr');
      const h = onPr({ [path]: 'x\n' });
      expect(run(h, [rec(h, 'approve', 'scoped')]), path).toMatch(/^failure Risky path/);
      expect(run(h, [rec(h, 'approve', 'security')]), path).toMatch(/^success/);
    }
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-B', 'pr');
    const workout = onPr({ 'apps/web/src/app/(coach)/clients/c/log/w/session-logger.tsx': 'x\n', 'packages/shared/src/logs/coach-session.ts': 'x\n' });
    expect(run(workout, [rec(workout, 'approve', 'scoped')])).toMatch(/^success/);
    // 14 paths × (2 git checkouts + a commit + 2 gate runs): well past vitest's 5 s default on a busy runner.
  }, 60_000);

  it('fails closed when the risky-path regex is invalid (grep exit 2 is never "no risky path")', () => {
    const broken = join(dir, '.broken-eval.sh');
    writeFileSync(broken, readFileSync(script, 'utf8').replace(/^RISKY_RE=.*$/m, "RISKY_RE='a('"));
    writeFileSync(join(dir, '.git', 'info', 'exclude'), '.records\n.broken-eval.sh\n');
    const h = onPr({ 'c.txt': 'c\n' });
    writeFileSync(join(dir, '.records'), `${rec(h)}\n`);
    const out = execFileSync('bash', [broken, h, 'main', join(dir, '.records')], {
      cwd: dir,
      env: { ...env, MAIN_REF: 'refs/heads/main' },
      encoding: 'utf8',
    }).trim();
    expect(out).toBe('failure Could not verify: the risky-path regex is invalid');
  });

  describe('rule 2 scope of a full record', () => {
    const risky = { 'supabase/migrations/1_x.sql': 'select 1;\n' };

    it('rejects a full record on an older head that had no risky path (e1)', () => {
      const a = onPr({ 'c.txt': 'c\n' });
      const b = onPr(risky);
      expect(run(b, [rec(a), rec(b, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
    });

    it('rejects it across a carried update too (e2)', () => {
      const a = onPr({ 'c.txt': 'c\n' });
      const b = onPr(risky);
      onMain({ 'd.txt': 'd\n' });
      const merged = updateFromMain();
      expect(run(merged, [rec(a), rec(b, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
    });

    it('rejects a full record naming a commit already on main (e6)', () => {
      const m = onMain({ 'd.txt': 'd\n' });
      git('checkout', '-q', 'pr');
      git('merge', '-q', '--no-edit', 'main');
      const b = onPr(risky);
      expect(run(b, [rec(m), rec(b, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
    });

    it('accepts a full record on the head, and on an ancestor that already had all risky paths', () => {
      const a = onPr(risky);
      const b = onPr({ 'c.txt': 'c\n' });
      expect(run(b, [rec(a), rec(b, 'approve', 'scoped')])).toMatch(/^success/);
      expect(run(a, [rec(a)])).toMatch(/^success/);
    });

    it('accepts a full record on an ancestor that has more risky paths than the head', () => {
      const a = onPr({ ...risky, 'supabase/migrations/2_y.sql': 'select 2;\n' });
      const b = onPr({ 'supabase/migrations/2_y.sql': 'select 2;\n' });
      expect(run(b, [rec(a), rec(b, 'approve', 'scoped')])).toMatch(/^success/);
    });

    it('still carries a full record through a MAX_CARRY chain of pure updates', () => {
      const a = onPr(risky);
      let head = a;
      for (let i = 0; i < 5; i++) {
        onMain({ [`m${i}.txt`]: `${i}\n` });
        head = updateFromMain();
      }
      expect(run(head, [rec(a)])).toMatch(/^success Carried over 5/);
    });
  });

  describe('bot vs human records', () => {
    const r5 = (sha: string, verdict: string, src?: string, scope = 'full') =>
      `${sha} ${scope} ${verdict} x${src ? ` ${src}` : ''}`;

    it('lets a bot approve satisfy the gate when no human fix-first is outstanding', () => {
      const h = onPr({ 'c.txt': 'c\n' });
      expect(run(h, [r5(h, 'approve', 'bot')])).toMatch(/^success/);
    });

    it('does not let a bot approve override a human fix-first, and a missing 5th field is human', () => {
      const h = onPr({ 'c.txt': 'c\n' });
      expect(run(h, [r5(h, 'fix-first', 'human'), r5(h, 'approve', 'bot')])).toMatch(/^failure Newest record: fix-first/);
      expect(run(h, [r5(h, 'fix-first'), r5(h, 'approve', 'bot')])).toMatch(/^failure Newest record: fix-first/);
    });

    it('lets a later human approve resolve a human fix-first', () => {
      const h = onPr({ 'c.txt': 'c\n' });
      expect(run(h, [r5(h, 'fix-first', 'human'), r5(h, 'approve', 'human')])).toMatch(/^success/);
      expect(run(h, [r5(h, 'fix-first'), r5(h, 'approve', 'bot'), r5(h, 'approve')])).toMatch(/^success/);
    });

    it('counts a bot fix-first, and a bot approve after a bot fix-first', () => {
      const h = onPr({ 'c.txt': 'c\n' });
      expect(run(h, [r5(h, 'approve', 'human'), r5(h, 'fix-first', 'bot')])).toMatch(/^failure Newest record: fix-first/);
      expect(run(h, [r5(h, 'fix-first', 'bot'), r5(h, 'approve', 'bot')])).toMatch(/^success/);
    });

    it('keeps a human fix-first on an earlier PR-only commit blocking bot approves on a newer commit', () => {
      const a = onPr({ 'c.txt': 'c\n' });
      const b = onPr({ 'd.txt': 'd\n' });
      expect(run(b, [r5(a, 'fix-first', 'human'), r5(b, 'approve', 'bot')])).toMatch(/^failure/);
      expect(run(b, [r5(a, 'fix-first', 'human'), r5(b, 'approve', 'bot'), r5(b, 'approve', 'human')])).toMatch(/^success/);
      expect(run(b, [r5(b, 'approve', 'bot')])).toMatch(/^success/);
    });

    it('does not let an old full approve count for rule 2 after a later fix-first on that sha', () => {
      const a = onPr({ 'supabase/migrations/1_x.sql': 'select 1;\n' });
      const b = onPr({ 'c.txt': 'c\n' });
      expect(run(b, [rec(a), rec(b, 'approve', 'scoped')])).toMatch(/^success/);
      expect(run(b, [rec(a), rec(a, 'fix-first'), rec(b, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
    });

    it('keeps a human fix-first blocking bot approves after the flagged commit is amended (new sha)', () => {
      const a = onPr({ 'c.txt': 'c\n' });
      git('reset', '-q', '--hard', 'HEAD~1');
      const a2 = onPr({ 'c.txt': 'c\n', 'e.txt': 'amended\n' });
      expect(run(a2, [r5(a, 'fix-first', 'human'), r5(a2, 'approve', 'bot')])).toMatch(/^failure/);
      expect(run(a2, [r5(a, 'fix-first', 'human'), r5(a2, 'approve', 'bot'), r5(a2, 'approve', 'human')])).toMatch(/^success/);
    });

    it('blocks a bot approve when a human fix-first comes after it', () => {
      const h = onPr({ 'c.txt': 'c\n' });
      expect(run(h, [r5(h, 'approve', 'bot'), r5(h, 'fix-first', 'human')])).toMatch(/^failure/);
      expect(run(h, [r5(h, 'approve', 'bot'), r5(h, 'fix-first', 'human'), r5(h, 'approve', 'human')])).toMatch(/^success/);
    });

    it('keeps an outstanding human fix-first through a carried update', () => {
      const a = onPr({ 'c.txt': 'c\n' });
      onMain({ 'd.txt': 'd\n' });
      const merged = updateFromMain();
      expect(run(merged, [r5(a, 'fix-first', 'human'), r5(a, 'approve', 'bot')])).toMatch(/^failure Newest record: fix-first/);
    });
  });

  describe('batch carry (rule 3)', () => {
    const member = (name: string, files: Record<string, string>) => {
      git('checkout', '-q', '-B', name, 'main');
      return commit(files, name);
    };
    /** Integration branch from main's tip: one --no-ff merge per member sha, in order. */
    const batch = (shas: string[]) => {
      git('checkout', '-q', '-B', 'batch', 'main');
      for (const sha of shas) git('merge', '-q', '--no-ff', '-m', `Merge ${sha}`, sha);
      return git('rev-parse', 'HEAD');
    };
    const runBatch = (head: string, records: string[], members: string[], prBase = 'main') => {
      writeFileSync(join(dir, '.members'), members.map((m) => `${m}\n`).join(''));
      writeFileSync(join(dir, '.records'), records.map((r) => `${r}\n`).join(''));
      return execFileSync('bash', [script, head, prBase, join(dir, '.records'), join(dir, '.members')], {
        cwd: dir,
        env: { ...env, MAIN_REF: 'refs/heads/main' },
        encoding: 'utf8',
      }).trim();
    };
    const listed = (shas: string[]) => shas.map((s) => `${s} main ${s}`);
    const approvals = (shas: string[]) => shas.map((s) => rec(s, 'approve', 'scoped'));
    const two = (): [string, string] => [member('m1', { 'x.txt': '1\n' }), member('m2', { 'y.txt': '2\n' })];

    it('carries approval for clean unedited merges of approved, current member heads', () => {
      const ms = two();
      const h = batch(ms);
      expect(runBatch(h, approvals(ms), listed(ms))).toMatch(/^success Batch carry: 2 member/);
    });

    it('does nothing without a members file (old behaviour: no record, no carry)', () => {
      const ms = two();
      const h = batch(ms);
      expect(run(h, approvals(ms))).toMatch(/^pending Waiting for a Review-Record for head/);
    });

    it('lets the head own record win over the carry', () => {
      const ms = two();
      const h = batch(ms);
      expect(runBatch(h, [rec(h, 'fix-first')], listed(ms))).toMatch(/^failure Newest record: fix-first/);
    });

    it('refuses a member without an approve record, or with a fix-first', () => {
      const ms = two();
      const h = batch(ms);
      expect(runBatch(h, approvals([ms[0]]), listed(ms))).toMatch(/^failure Batch carry refused: member .* no approve/);
      expect(runBatch(h, [...approvals(ms), rec(ms[1], 'fix-first', 'scoped')], listed(ms))).toMatch(/^failure Batch carry refused/);
      expect(runBatch(h, [...approvals(ms), `${ms[1]} scoped fix-first fable human`], listed(ms))).toMatch(/^failure Batch carry refused/);
    });

    it('does not let a human approve on member B clear a human fix-first on member A', () => {
      const ms = two();
      const h = batch(ms);
      const recs = [`${ms[0]} scoped fix-first fable human`, `${ms[0]} scoped approve fable bot`, `${ms[1]} scoped approve fable human`];
      expect(runBatch(h, recs, listed(ms))).toMatch(/^failure Batch carry refused: unresolved human fix-first on/);
      expect(runBatch(h, [...recs, `${ms[0]} scoped approve fable human`], listed(ms))).toMatch(/^success Batch carry/);
    });

    it('refuses on a human fix-first recorded on an older batch head', () => {
      const ms = two();
      const old = batch([ms[0]]);
      const h = batch(ms);
      const recs = [`${old} scoped fix-first fable human`, ...approvals(ms)];
      expect(runBatch(h, recs, listed(ms))).toMatch(/^failure Batch carry refused: .*human fix-first/);
    });

    it('refuses a record that belongs to a different sha (only exact heads count)', () => {
      const ms = two();
      const h = batch(ms);
      expect(runBatch(h, [rec(ms[0], 'approve', 'scoped'), rec((ms[1][0] === 'f' ? 'e' : 'f') + ms[1].slice(1), 'approve', 'scoped')], listed(ms))).toMatch(/^failure Batch carry refused/);
    });

    it('refuses a hand-edited merge commit', () => {
      const ms = two();
      git('checkout', '-q', '-B', 'batch', 'main');
      git('merge', '-q', '--no-ff', '-m', 'a', ms[0]);
      git('merge', '-q', '--no-ff', '-m', 'b', ms[1]);
      write({ 'sneaky.txt': 'hand edit\n' });
      git('add', '-A');
      git('commit', '-q', '--amend', '--no-edit');
      expect(runBatch(git('rev-parse', 'HEAD'), approvals(ms), listed(ms))).toMatch(/^failure Batch carry refused: merge of .* hand edits/);
    });

    it('refuses a forged batch: one plain commit with the members content, or an unlisted second parent', () => {
      const ms = two();
      git('checkout', '-q', '-B', 'batch', 'main');
      const flat = commit({ 'x.txt': '1\n', 'y.txt': '2\n' }, 'flat');
      expect(runBatch(flat, approvals(ms), listed(ms))).toMatch(/^failure Batch carry refused: .* not a 2-parent merge/);
      const stranger = member('m3', { 'z.txt': '3\n' });
      const h = batch([ms[0], stranger]);
      expect(runBatch(h, [...approvals(ms), ...approvals([stranger])], listed(ms))).toMatch(/^failure Batch carry refused: .* not a listed member/);
    });

    it('refuses a risky path in a member or in the integrated diff', () => {
      const ok = member('m1', { 'x.txt': '1\n' });
      const bad = member('m2', { 'scripts/evil.sh': 'x\n' });
      const h = batch([ok, bad]);
      expect(runBatch(h, approvals([ok, bad]), listed([ok, bad]))).toMatch(/^failure Batch carry refused: member .* risky path/);
      // approved with the full scope does not help: batches never carry risky changes
      expect(runBatch(h, [rec(ok, 'approve', 'full'), rec(bad, 'approve', 'full')], listed([ok, bad]))).toMatch(/^failure Batch carry refused/);
    });

    it('refuses a member whose PR head moved, or whose PR no longer targets main', () => {
      const ms = two();
      const h = batch(ms);
      const moved = [`${ms[0]} main ${ms[0]}`, `${ms[1]} main ${'e'.repeat(40)}`];
      expect(runBatch(h, approvals(ms), moved)).toMatch(/^failure Batch carry refused: member head moved/);
      expect(runBatch(h, approvals(ms), [`${ms[0]} main ${ms[0]}`, `${ms[1]} dev ${ms[1]}`])).toMatch(/^failure Batch carry refused: .* targets dev/);
    });

    it('refuses when main moved on after the batch was built', () => {
      const ms = two();
      const h = batch(ms);
      onMain({ 'later.txt': 'x\n' });
      expect(runBatch(h, approvals(ms), listed(ms))).toMatch(/^failure Batch carry refused/);
    });

    it('refuses an empty members file', () => {
      const ms = two();
      const h = batch(ms);
      expect(runBatch(h, approvals(ms), [])).toMatch(/^failure Batch carry refused: no members listed/);
    });

    it('allows exactly 8 members and refuses 9', () => {
      const ms = Array.from({ length: 9 }, (_, i) => member(`m${i}`, { [`f${i}.txt`]: `${i}\n` }));
      const eight = ms.slice(0, 8);
      expect(runBatch(batch(eight), approvals(eight), listed(eight))).toMatch(/^success Batch carry: 8 member/);
      expect(runBatch(batch(ms), approvals(ms), listed(ms))).toMatch(/^failure Batch carry refused: more than 8 members/);
    }, 30_000); // builds 9 git repos; the 5s default timed out on a loaded CI runner

    it('fails when the PR base is not main', () => {
      const ms = two();
      expect(runBatch(batch(ms), approvals(ms), listed(ms), 'dev')).toMatch(/^failure PR base is dev/);
    });
  });

  describe('risky path list', () => {
    it.each([
      'scripts/x.sh',
      '.claude/settings.json',
      'CLAUDE.md',
      'SECURITY.md',
      'docs/security-model.md',
      'apps/web/src/middleware.ts',
      'apps/admin/src/lib/supabase/middleware.ts',
      'pnpm-lock.yaml',
      'package-lock.json',
      'yarn.lock',
      'apps/web/.github/x.yml'.replace('apps/web/', ''),
    ])('needs a full or security record for %s', (path) => {
      const h = onPr({ [path]: 'x\n' });
      expect(run(h, [rec(h, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
      expect(run(h, [rec(h, 'approve', 'full')])).toMatch(/^success/);
      expect(run(h, [rec(h, 'approve', 'security')])).toMatch(/^success/);
    });

    it('flags a non-ASCII path under a risky prefix (git must not quote it)', () => {
      const h = onPr({ 'scripts/\u00e9.sh': 'x\n' });
      expect(run(h, [rec(h, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
      expect(run(h, [rec(h, 'approve', 'full')])).toMatch(/^success/);
    });

    it.each(['scripts/a"b.sh', '.github/workflows/a"b.yml'])('flags a path git still quotes (%s): any quoted path is risky', (path) => {
      const h = onPr({ [path]: 'x\n' });
      expect(run(h, [rec(h, 'approve', 'scoped')])).toMatch(/^failure Risky path/);
      expect(run(h, [rec(h, 'approve', 'full')])).toMatch(/^success/);
    });

    it('does not flag ordinary paths', () => {
      const h = onPr({ 'apps/web/src/page.tsx': 'x\n', 'docs/notes.md': 'x\n' });
      expect(run(h, [rec(h, 'approve', 'scoped')])).toMatch(/^success/);
    });
  });

  it('ignores .gitattributes from the PR when re-merging (a union driver cannot hide a conflict)', () => {
    const approved = onPr({ '.gitattributes': 'b.txt merge=union\n', 'b.txt': 'pr\n' });
    onMain({ 'b.txt': 'main\n' });
    const merged = updateFromMain(); // git merge here honours the union attribute, so it "merges cleanly"
    expect(run(merged, [rec(approved)])).toMatch(/^pending .*conflicts/);
  });

  it('fails closed on a head that was never fetched', () => {
    expect(run('0'.repeat(40), [])).toMatch(/^failure Could not verify/);
  });
});

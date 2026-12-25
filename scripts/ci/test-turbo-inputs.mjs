// Checks that turbo.json makes a change re-run every task that depends on it, so an old saved pass is never replayed
// over a real failure (24 Dec 2026: #869 was approved with a failing phone test that way).
// Works in a throwaway clone, so it never touches this checkout. Run after `pnpm install`:
//   node scripts/ci/test-turbo-inputs.mjs
/* global console */
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '../..');
const turbo = path.join(root, 'node_modules/.bin/turbo');
const dir = mkdtempSync(path.join(tmpdir(), 'turbo-inputs-'));
const clone = path.join(dir, 'repo');
// Only the clone's own git folder and the base commit given below may decide what counts as changed.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|GITHUB_|TURBO_|CI$)/.test(k)));
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: clone, env, encoding: 'utf8' });

/** Every task that has a real script, with its hash. */
function tasks(affected) {
  const out = execFileSync(turbo, ['typecheck', 'lint', 'test', '--dry=json', ...(affected ? ['--affected'] : [])], {
    cwd: clone,
    env: { ...env, TURBO_TELEMETRY_DISABLED: '1', ...(affected ? { TURBO_SCM_BASE: 'HEAD~1', TURBO_SCM_HEAD: 'HEAD' } : {}) },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const all = JSON.parse(out.slice(out.indexOf('{'))).tasks;
  return new Map(all.filter((t) => t.command !== '<NONEXISTENT>').map((t) => [t.taskId, t.hash]));
}

const shared = '@caltracker/shared';
const tokens = '@caltracker/design-tokens';
const scripts = '@caltracker/scripts';
const of = (pkgs, names = ['typecheck', 'lint', 'test']) => pkgs.flatMap((p) => names.map((n) => `${p}#${n}`));
const apps = ['mobile', 'web', 'admin'];

const CASES = [
  { file: 'packages/shared/src/index.ts', needs: of([shared, scripts, ...apps]), never: of([tokens]) },
  { file: 'packages/design-tokens/package.json', needs: of([tokens, ...apps]), never: of([shared]) },
  { file: 'packages/design-tokens/src/logo.ts', needs: of([tokens, scripts, ...apps]), never: of([shared]) },
  { file: 'apps/mobile/scripts/local-status.ts', needs: of(['mobile', scripts]), never: of(['web', 'admin', shared]) },
  { file: 'eslint.config.mjs', needs: 'all' },
  { file: 'tsconfig.base.json', needs: 'all' },
  { file: 'supabase/config.toml', needs: of([shared, 'web', scripts], ['test']) },
  { file: 'supabase/migrations/20261130000100_billing_tables.sql', needs: of([shared, 'web', scripts], ['test']) },
  { file: 'supabase/tests/food_norm.test.sql', needs: of([shared], ['test']) },
  { file: 'docs/design/animal-facts.md', needs: of([shared], ['test']) },
  { file: 'apps/web/wrangler.jsonc', needs: [...of(['web']), `${scripts}#test`], never: of(['mobile', 'admin', shared]) },
  { file: '.claude/agents/reviewer.md', needs: of([scripts], ['test']) },
  { file: '.claude/hooks/ci-queue-guard.sh', needs: of([scripts], ['test']) },
  // The saved results stay useful: one app's code re-runs that app only.
  { file: 'apps/web/src/lib/action-errors.ts', needs: of(['web']), never: of(['mobile', 'admin', shared, tokens]) },
];

let failed = 0;
try {
  execFileSync('git', ['clone', '-q', '--shared', root, clone], { env });
  copyFileSync(path.join(root, 'turbo.json'), path.join(clone, 'turbo.json')); // also check an uncommitted edit
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  const base = tasks(false);
  if (base.size < 18) throw new Error(`expected at least 18 tasks, turbo listed ${base.size}`);
  for (const { file, needs, never = [] } of CASES) {
    git('ls-files', '--error-unmatch', file); // a renamed file must not make its case pass by accident
    appendFileSync(path.join(clone, file), '\n');
    git('commit', '-qam', 'change');
    const now = tasks(false);
    const picked = tasks(true); // what a pull request runs
    const want = needs === 'all' ? [...base.keys()] : needs;
    const problems = [
      ...[...want, ...never].filter((t) => !base.has(t)).map((t) => `${t} does not exist`),
      ...want.filter((t) => now.get(t) === base.get(t)).map((t) => `${t} would replay an old result`),
      ...want.filter((t) => !picked.has(t)).map((t) => `${t} would not run on a pull request`),
      ...never.filter((t) => now.get(t) !== base.get(t)).map((t) => `${t} re-runs for no reason`),
    ];
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${file}`);
    for (const p of problems) console.log(`       ${p}`);
    failed += problems.length ? 1 : 0;
    git('reset', '-q', '--hard', 'HEAD~1');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`passed ${CASES.length - failed}, failed ${failed}`);
process.exit(failed ? 1 : 0);

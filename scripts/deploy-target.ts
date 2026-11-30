import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Proves a deploy goes to the Workers its target says, and that they then serve this build (docs/runbooks/environments.md,
// "Deploy safety checks"). Written after Deploy production run 46358063763: `target == 'production' && '' || ':staging'`
// is ':staging' for production too (an empty string is false in GitHub expressions), so production built and deployed
// with wrangler.staging.jsonc to the STAGING Workers while every check still looked at the production names and passed.
//
// _deploy.yml runs this file from the workflow's own commit (not the commit being deployed), so a rollback to an older
// commit is checked the same way. Node runs it directly (type stripping): node: imports only, erasable syntax only.
//
//   node scripts/deploy-target.ts plan --root <checkout> --target production --suffix '' --admin true \
//     --web-worker caltracker-web-staging --web-config wrangler.jsonc --admin-worker caltracker-admin --admin-config wrangler.jsonc
//   node scripts/deploy-target.ts deployed-version --worker <name> --log <deploy log>
//   node scripts/deploy-target.ts check-active --worker <name> --version <id> --status <wrangler deployments status --json>
//   node scripts/deploy-target.ts live-build --url <https://host/path> --sha <commit> [--tries 30] [--delay-ms 5000]

export type Target = 'staging' | 'production';
export type App = 'web' | 'admin';

export interface AppTarget {
  worker: string;
  config: string;
  host: string;
}

/**
 * Written out by hand, on purpose: the guard must not trust the workflow's expressions it is checking. Production keeps
 * its pre-split Worker names (caltracker-web-staging is the production coach site, despite the name).
 */
export const EXPECTED: Record<Target, { suffix: string; web: AppTarget; admin: AppTarget }> = {
  production: {
    suffix: '',
    web: { worker: 'caltracker-web-staging', config: 'wrangler.jsonc', host: 'coach.sovafit.app' },
    admin: { worker: 'caltracker-admin', config: 'wrangler.jsonc', host: 'admin.sovafit.app' },
  },
  staging: {
    suffix: ':staging',
    web: { worker: 'sovafit-web-staging', config: 'wrangler.staging.jsonc', host: 'test.sovafit.app' },
    admin: { worker: 'sovafit-admin-staging', config: 'wrangler.staging.jsonc', host: 'test-admin.sovafit.app' },
  },
};

/** The wrangler config a `opennextjs-cloudflare build|deploy` script uses: its --config / -c, else wrangler.jsonc. */
export function configOfScript(script: string): string {
  const m = /(?:^|\s)(?:--config|-c)(?:=|\s+)(\S+)/.exec(script);
  return m?.[1] ?? 'wrangler.jsonc';
}

/** The "name" of a wrangler.jsonc (comments allowed; the first top-level "name" key). */
export function workerNameOf(configText: string): string | undefined {
  const withoutComments = configText.replace(/^\s*\/\/.*$/gm, '');
  return /"name"\s*:\s*"([^"]+)"/.exec(withoutComments)?.[1];
}

/** The custom-domain hosts in a wrangler.jsonc. */
export function hostsOf(configText: string): string[] {
  return [...configText.replace(/^\s*\/\/.*$/gm, '').matchAll(/"pattern"\s*:\s*"([^"]+)"/g)].map((m) => m[1] ?? '');
}

export interface PlanInput {
  target: string;
  suffix: string;
  app: App;
  worker: string;
  config: string;
  /** apps/<app>/package.json "scripts". */
  scripts: Record<string, string>;
  /** Reads apps/<app>/<file>; undefined when it does not exist. */
  readConfig: (file: string) => string | undefined;
}

/** Everything that disagrees between the target, the workflow's settings and the files the scripts will deploy with. */
export function planProblems(p: PlanInput): string[] {
  if (p.target !== 'production' && p.target !== 'staging') return [`Unknown target '${p.target}' (staging or production).`];
  const want = EXPECTED[p.target];
  const exp = want[p.app];
  const problems: string[] = [];
  const say = (s: string) => problems.push(`${p.app} (${p.target}): ${s}`);
  if (p.suffix !== want.suffix) say(`script suffix is '${p.suffix}', expected '${want.suffix}'.`);
  if (p.worker !== exp.worker) say(`Worker name is ${p.worker}, expected ${exp.worker}.`);
  if (p.config !== exp.config) say(`wrangler config is ${p.config}, expected ${exp.config}.`);
  for (const kind of ['cf:build', 'cf:deploy']) {
    const name = `${kind}${p.suffix}`;
    const script = p.scripts[name];
    if (script === undefined) {
      say(`package.json has no "${name}" script.`);
      continue;
    }
    const used = configOfScript(script);
    if (used !== exp.config) say(`"${name}" uses ${used}, expected ${exp.config}.`);
    const text = p.readConfig(used);
    if (text === undefined) {
      say(`"${name}" uses ${used}, which does not exist.`);
      continue;
    }
    const deployed = workerNameOf(text);
    if (deployed !== exp.worker) say(`${used} (used by "${name}") deploys to ${deployed ?? '(no name)'}, expected ${exp.worker}.`);
    if (!hostsOf(text).includes(exp.host)) say(`${used} (used by "${name}") does not serve ${exp.host}.`);
  }
  return problems;
}

/**
 * The version id this run's deploy created for `worker`, from the deploy step's log. Wrangler prints
 * "Uploaded <worker> (…)" then "Current Version ID: <id>" (or "Worker Version ID:" for a versions upload); a retried
 * upload appends, so the last pair wins. Throws when the log uploaded a different Worker or names no version.
 */
export function deployedVersion(log: string, worker: string): string {
  const uploaded = [...log.matchAll(/^\s*Uploaded ([A-Za-z0-9-]+) \(/gm)].map((m) => m[1]);
  const other = uploaded.filter((w) => w !== worker);
  if (other.length) throw new Error(`The deploy uploaded ${[...new Set(other)].join(', ')}, not ${worker}.`);
  if (!uploaded.length) throw new Error(`The deploy log has no "Uploaded ${worker}" line.`);
  const ids = [...log.matchAll(/(?:Current|Worker) Version ID: ([0-9a-f-]{36})/g)].map((m) => m[1] ?? '');
  const last = ids.at(-1);
  if (!last) throw new Error(`The deploy log names no version id for ${worker}.`);
  return last;
}

/** What is wrong with `wrangler deployments status --json` for a Worker that should now run `version` at 100%. */
export function activeVersionProblem(statusJson: string, worker: string, version: string): string | undefined {
  let d: { versions?: { version_id?: string; percentage?: number }[] };
  try {
    d = JSON.parse(statusJson.slice(statusJson.indexOf('{'))) as typeof d;
  } catch {
    return `Could not read the deployment of ${worker}.`;
  }
  const versions = d.versions ?? [];
  const ours = versions.find((v) => v.version_id === version);
  if (!ours) {
    return `${worker} is serving ${versions.map((v) => v.version_id).join(', ') || 'nothing'}, not ${version} (the version this run deployed).`;
  }
  if (ours.percentage !== 100) return `${worker} sends only ${ours.percentage ?? 0}% of traffic to ${version}.`;
  return undefined;
}

/** What is wrong with a live response's X-Sovafit-Build header, for the build of `sha`. */
export function buildHeaderProblem(header: string | null, sha: string): string | undefined {
  if (!/^[0-9a-f]{40}$/.test(sha)) return `The expected commit '${sha}' is not a full commit sha.`;
  if (!header) return 'The response has no X-Sovafit-Build header.';
  if (header.trim() !== sha) return `The site serves build ${header.trim()}, not ${sha}.`;
  return undefined;
}

function arg(args: string[], name: string, fallback?: string): string {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is required.`);
  return v;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...args] = argv;
  const fail = (msg: string) => {
    console.error(`::error::${msg}`);
    return 1;
  };
  switch (cmd) {
    case 'plan': {
      const root = arg(args, 'root');
      const target = arg(args, 'target');
      const suffix = arg(args, 'suffix', '');
      const apps: App[] = arg(args, 'admin', 'false') === 'true' ? ['web', 'admin'] : ['web'];
      const problems: string[] = [];
      for (const app of apps) {
        const dir = join(root, 'apps', app);
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
        const worker = arg(args, `${app}-worker`);
        const config = arg(args, `${app}-config`);
        problems.push(
          ...planProblems({
            target, suffix, app, worker, config,
            scripts: pkg.scripts ?? {},
            readConfig: (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : undefined),
          }),
        );
        console.log(`${target}: ${app} -> Worker ${worker}, apps/${app}/${config}, "cf:deploy${suffix}"`);
      }
      for (const p of problems) console.error(`::error::${p}`);
      if (problems.length) return fail(`Refusing to deploy: the ${target} target and the Worker configs disagree (see above).`);
      console.log('Deploy target OK: the workflow settings, package scripts and wrangler configs all point at the same Workers.');
      return 0;
    }
    case 'deployed-version': {
      try {
        console.log(deployedVersion(readFileSync(arg(args, 'log'), 'utf8'), arg(args, 'worker')));
        return 0;
      } catch (e) {
        return fail((e as Error).message);
      }
    }
    case 'check-active': {
      const worker = arg(args, 'worker');
      const problem = activeVersionProblem(readFileSync(arg(args, 'status'), 'utf8'), worker, arg(args, 'version'));
      if (problem) return fail(problem);
      console.log(`${worker} serves ${arg(args, 'version')} at 100%.`);
      return 0;
    }
    case 'live-build': {
      const url = arg(args, 'url');
      const sha = arg(args, 'sha');
      const tries = Number(arg(args, 'tries', '30'));
      const delay = Number(arg(args, 'delay-ms', '5000'));
      let problem: string | undefined = 'not checked';
      for (let i = 1; i <= tries; i++) {
        const u = new URL(url);
        u.searchParams.set('build-check', `${Date.now()}`);
        try {
          const res = await fetch(u, { redirect: 'manual', headers: { 'cache-control': 'no-cache' } });
          problem = buildHeaderProblem(res.headers.get('x-sovafit-build'), sha);
        } catch (e) {
          problem = `Request failed: ${(e as Error).message}`;
        }
        if (!problem) {
          console.log(`${url} serves build ${sha}.`);
          return 0;
        }
        if (i < tries) await new Promise((r) => setTimeout(r, delay));
      }
      return fail(`${url}: ${problem} (after ${tries} tries).`);
    }
    default:
      return fail(`Unknown command '${cmd ?? ''}' (plan, deployed-version, check-active, live-build).`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(`::error::${(e as Error).message}`);
      process.exit(1);
    },
  );
}

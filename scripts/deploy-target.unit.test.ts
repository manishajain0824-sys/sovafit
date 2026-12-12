import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED,
  activeVersionProblem,
  buildHeaderProblem,
  configOfScript,
  deployedVersion,
  hostsOf,
  planProblems,
  workerNameOf,
  type App,
  type PlanInput,
} from './deploy-target';

const root = join(__dirname, '..');
const repoInput = (app: App, target: 'staging' | 'production', over: Partial<PlanInput> = {}): PlanInput => {
  const dir = join(root, 'apps', app);
  const want = EXPECTED[target];
  return {
    target,
    suffix: want.suffix,
    app,
    worker: want[app].worker,
    config: want[app].config,
    url: `https://${want[app].host}`,
    scripts: (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts,
    readConfig: (f) => {
      try {
        return readFileSync(join(dir, f), 'utf8');
      } catch {
        return undefined;
      }
    },
    ...over,
  };
};

describe('planProblems on this repo', () => {
  for (const target of ['production', 'staging'] as const) {
    for (const app of ['web', 'admin'] as const) {
      it(`${target} ${app}: workflow settings, scripts and config agree`, () => {
        expect(planProblems(repoInput(app, target))).toEqual([]);
      });
    }
  }

  it('catches run 46358063763: production with the :staging scripts', () => {
    const problems = planProblems(repoInput('web', 'production', { suffix: ':staging' }));
    expect(problems.join('\n')).toContain("script suffix is ':staging', expected ''");
    expect(problems.join('\n')).toContain('"cf:deploy:staging" uses wrangler.staging.jsonc, expected wrangler.jsonc');
    expect(problems.join('\n')).toContain('deploys to sovafit-web-staging, expected caltracker-web-staging');
  });

  it('catches staging pointed at the production scripts or Workers', () => {
    expect(planProblems(repoInput('admin', 'staging', { suffix: '' })).join('\n')).toContain('deploys to caltracker-admin');
    expect(planProblems(repoInput('web', 'staging', { worker: 'caltracker-web-staging' }))).toHaveLength(1);
    expect(planProblems(repoInput('web', 'staging', { config: 'wrangler.jsonc' }))).toHaveLength(1);
  });

  it('catches a smoke/build URL that points at the other environment', () => {
    expect(planProblems(repoInput('web', 'production', { url: 'https://test.sovafit.app' }))).toEqual([
      'web (production): the site checked after the deploy is https://test.sovafit.app, expected https://coach.sovafit.app.',
    ]);
    expect(planProblems(repoInput('admin', 'staging', { url: 'https://admin.sovafit.app' }))).toHaveLength(1);
  });

  it('rejects a config that also claims a host of the other environment', () => {
    const cfg = (hosts: string[]) => () => JSON.stringify({ name: 'caltracker-web-staging', routes: hosts.map((pattern) => ({ pattern })) });
    const prod = planProblems(repoInput('web', 'production', { readConfig: cfg(['coach.sovafit.app', 'test.sovafit.app']) }));
    expect(prod.join('\n')).toContain('also claims the staging host test.sovafit.app');
    const stagingCfg = () => JSON.stringify({ name: 'sovafit-web-staging', routes: [{ pattern: 'test.sovafit.app' }, { pattern: 'coach.sovafit.app' }] });
    const staging = planProblems(repoInput('web', 'staging', { readConfig: stagingCfg }));
    expect(staging.join('\n')).toContain('also claims the production host coach.sovafit.app');
  });

  it('refuses an unknown target and a missing script or config', () => {
    expect(planProblems(repoInput('web', 'production', { target: 'prod' }))).toEqual(["Unknown target 'prod' (staging or production)."]);
    expect(planProblems(repoInput('web', 'production', { scripts: {} })).join('\n')).toContain('no "cf:deploy" script');
    expect(planProblems(repoInput('web', 'production', { readConfig: () => undefined })).join('\n')).toContain('does not exist');
  });

  it('works for a commit from before the split (production only had wrangler.jsonc)', () => {
    const old = repoInput('web', 'production', { scripts: { 'cf:build': 'opennextjs-cloudflare build', 'cf:deploy': 'opennextjs-cloudflare deploy' } });
    expect(planProblems(old)).toEqual([]);
  });
});

describe('config parsing', () => {
  it('reads --config / -c, defaulting to wrangler.jsonc', () => {
    expect(configOfScript('opennextjs-cloudflare deploy')).toBe('wrangler.jsonc');
    expect(configOfScript('opennextjs-cloudflare deploy --config wrangler.staging.jsonc')).toBe('wrangler.staging.jsonc');
    expect(configOfScript('opennextjs-cloudflare build --config=wrangler.staging.jsonc')).toBe('wrangler.staging.jsonc');
    expect(configOfScript('opennextjs-cloudflare build -c x.jsonc')).toBe('x.jsonc');
  });

  it('reads the top-level Worker name and hosts, ignoring // and /* */ comments', () => {
    const text =
      '{\n  /* "name": "block" */\n  "services": [{ "binding": "X", "name": "nested" }],\n  // "name": "old"\n  "name": "w", // trailing "name": "x"\n' +
      '  "routes": [{ "pattern": "a.sovafit.app" }, { "pattern": "b.sovafit.app" }]\n}';
    expect(workerNameOf(text)).toBe('w');
    expect(hostsOf(text)).toEqual(['a.sovafit.app', 'b.sovafit.app']);
    expect(workerNameOf('{ "url": "https://x//y", "name": "z" }')).toBe('z');
    expect(workerNameOf('not json')).toBeUndefined();
    expect(hostsOf('not json')).toEqual([]);
  });
});

describe('deployedVersion', () => {
  const log = (worker: string, id: string) =>
    `Uploaded 25 of 74 assets\n✨ Success! Uploaded 74 files\nUploaded ${worker} (9.18 sec)\nDeployed ${worker} triggers (1.02 sec)\nCurrent Version ID: ${id}\n`;
  const a = '213a6922-df5f-452e-9ea7-0cfd6076a821';
  const b = '51eceeca-4585-48b2-a871-ef3d87f6efb4';

  it('returns the version id of the Worker this run uploaded (the last one after a retry)', () => {
    expect(deployedVersion(log('caltracker-web-staging', a), 'caltracker-web-staging')).toBe(a);
    expect(deployedVersion(log('caltracker-web-staging', a) + log('caltracker-web-staging', b), 'caltracker-web-staging')).toBe(b);
  });

  it('fails when the deploy went to another Worker (run 46358063763)', () => {
    expect(() => deployedVersion(log('sovafit-web-staging', a), 'caltracker-web-staging')).toThrow(/uploaded sovafit-web-staging, not caltracker-web-staging/);
  });

  it('fails when nothing was uploaded or no version is named', () => {
    expect(() => deployedVersion('', 'w')).toThrow(/no "Uploaded w" line/);
    expect(() => deployedVersion('Uploaded w (1 sec)\n', 'w')).toThrow(/no version id/);
  });
});

describe('activeVersionProblem', () => {
  const id = '213a6922-df5f-452e-9ea7-0cfd6076a821';
  const status = (versions: object[]) => `some banner\n${JSON.stringify({ id: 'dep', versions })}`;

  it('passes when this run\'s version serves 100%', () => {
    expect(activeVersionProblem(status([{ version_id: id, percentage: 100 }]), 'w', id)).toBeUndefined();
  });

  it('fails when another version is live, or ours only partly', () => {
    expect(activeVersionProblem(status([{ version_id: 'old', percentage: 100 }]), 'w', id)).toMatch(/serving old, not/);
    expect(activeVersionProblem(status([{ version_id: id, percentage: 10 }, { version_id: 'old', percentage: 90 }]), 'w', id)).toMatch(/only 10%/);
    expect(activeVersionProblem('not json', 'w', id)).toMatch(/Could not read/);
  });
});

describe('buildHeaderProblem', () => {
  const sha = 'c336e2bfd34cffc4eec40591ba99ea76a7dc9c44';
  it('passes only for the exact target and commit', () => {
    expect(buildHeaderProblem(`production:${sha}`, 'production', sha)).toBeUndefined();
    expect(buildHeaderProblem(null, 'production', sha)).toMatch(/no X-Sovafit-Build/);
    expect(buildHeaderProblem(`production:d64ab4fd00000000000000000000000000000000`, 'production', sha)).toMatch(/serves build production:d64ab4fd/);
    expect(buildHeaderProblem(`production:${sha}`, 'production', 'c336e2b')).toMatch(/not a full commit sha/);
    expect(buildHeaderProblem(`production:${sha}`, 'prod', sha)).toMatch(/Unknown target/);
  });

  it('fails when the same commit is served by the other environment (staging already has it)', () => {
    expect(buildHeaderProblem(`staging:${sha}`, 'production', sha)).toMatch(/serves build staging:/);
    expect(buildHeaderProblem(sha, 'production', sha)).toMatch(/not production:/);
  });
});

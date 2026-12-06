import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keeps the staging and production Cloudflare Workers apart (docs/runbooks/environments.md). Production is each app's
// wrangler.jsonc, staging its wrangler.staging.jsonc. The deploy workflow (_deploy.yml) runs this before building,
// and `pnpm check` runs the unit test, so a copy-paste that gives staging a production Worker name or host fails
// before anything is deployed. Run directly: `pnpm --filter @caltracker/scripts exec tsx wrangler-targets.ts`.

export interface WranglerRoute {
  pattern: string;
  custom_domain?: boolean;
  zone_name?: string;
}

export interface WranglerConfig {
  name: string;
  routes?: WranglerRoute[];
  services?: { binding: string; service: string }[];
}

/** The production hosts as they are today. Changing one is a production change, not a refactor. */
export const PRODUCTION_HOSTS = {
  web: ['staging.sovafit.app', 'coach.sovafit.app', 'sovafit.app'],
  admin: ['admin.sovafit.app'],
} as const;

/** Strips // and /* *\/ comments outside strings, so JSONC parses as JSON (no trailing commas in our files). */
export function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += c;
    }
  }
  return out;
}

export function parseWranglerConfig(text: string): WranglerConfig {
  return JSON.parse(stripJsonComments(text)) as WranglerConfig;
}

const hosts = (c: WranglerConfig) => (c.routes ?? []).map((r) => r.pattern);

/** What is wrong with one app's pair of configs; empty when they are safely apart. */
export function targetProblems(app: keyof typeof PRODUCTION_HOSTS, production: WranglerConfig, staging: WranglerConfig): string[] {
  const problems: string[] = [];
  if (production.name === staging.name) problems.push(`${app}: staging and production use the same Worker name (${staging.name}).`);
  const prodHosts = hosts(production);
  const expected = [...PRODUCTION_HOSTS[app]];
  if (JSON.stringify([...prodHosts].sort()) !== JSON.stringify([...expected].sort())) {
    problems.push(`${app}: production routes changed (${prodHosts.join(', ')}; expected ${expected.join(', ')}).`);
  }
  const stagingHosts = hosts(staging);
  if (stagingHosts.length === 0) problems.push(`${app}: staging has no route.`);
  for (const h of stagingHosts) {
    if (prodHosts.includes(h) || (expected as string[]).includes(h)) problems.push(`${app}: staging claims the production host ${h}.`);
    if (!/^test(-[a-z]+)?\.sovafit\.app$/.test(h)) problems.push(`${app}: staging host ${h} is not a test*.sovafit.app host.`);
  }
  for (const [label, c] of [['production', production], ['staging', staging]] as const) {
    const self = c.services?.find((s) => s.binding === 'WORKER_SELF_REFERENCE');
    if (self && self.service !== c.name) problems.push(`${app}: the ${label} self-reference points at ${self.service}, not ${c.name}.`);
  }
  return problems;
}

/** The old coach address: apps/web/src/proxy.ts 301s every page there to the coach site (no app, no X-Sovafit-Build). */
const REDIRECT_ONLY_HOST = 'staging.sovafit.app';

/** `SITE_URL: ${{ inputs.target == 'production' && 'https://a' || 'https://b' }}` -> { production: a, staging: b }. */
export function deployUrlHosts(workflow: string, variable: string): { production: string; staging: string } | null {
  const m = new RegExp(`^\\s*${variable}: \\$\\{\\{ inputs\\.target == 'production' && 'https://([^'/]+)' \\|\\| 'https://([^'/]+)' \\}\\}`, 'm').exec(workflow);
  return m?.[1] && m[2] ? { production: m[1], staging: m[2] } : null;
}

/**
 * Before deploying, _deploy.yml runs each built Worker with `wrangler dev` and expects /sign-in to carry
 * X-Sovafit-Build. wrangler dev hands the Worker the config's FIRST route as its origin unless --local-upstream says
 * otherwise; production web's first route is the redirect-only old address, so every request got a 301 and the check
 * failed (Deploy production run 46379780193). The local check must use the live site's host, and that host must be a
 * route the app really serves.
 */
export function deployLocalCheckProblems(workflow: string, configs: Record<'web' | 'admin', Record<'production' | 'staging', WranglerConfig>>): string[] {
  const problems: string[] = [];
  if (!/wrangler dev [^\n]*--local-upstream "\$host"/.test(workflow)) {
    problems.push('_deploy.yml: the local Worker check runs `wrangler dev` without --local-upstream "$host" (the first route would be the origin).');
  }
  for (const [app, variable] of [['web', 'SITE_URL'], ['admin', 'ADMIN_URL']] as const) {
    if (!new RegExp(`check ${app} \\d+ "\\$[A-Z_]+" "\\$${variable}"`).test(workflow)) {
      problems.push(`_deploy.yml: the local Worker check of ${app} is not given "$${variable}" as its host.`);
    }
    const urls = deployUrlHosts(workflow, variable);
    if (!urls) {
      problems.push(`_deploy.yml: ${variable} is not the expected production/staging expression.`);
      continue;
    }
    for (const target of ['production', 'staging'] as const) {
      const host = urls[target];
      if (host === REDIRECT_ONLY_HOST) problems.push(`${app} ${target}: ${variable} is ${host}, which only redirects.`);
      if (!hosts(configs[app][target]).includes(host)) problems.push(`${app} ${target}: ${variable} host ${host} is not a route of its wrangler config.`);
    }
  }
  return problems;
}

export function checkRepo(root: string): string[] {
  const read = (app: string, file: string) => parseWranglerConfig(readFileSync(join(root, 'apps', app, file), 'utf8'));
  const configs = {
    web: { production: read('web', 'wrangler.jsonc'), staging: read('web', 'wrangler.staging.jsonc') },
    admin: { production: read('admin', 'wrangler.jsonc'), staging: read('admin', 'wrangler.staging.jsonc') },
  };
  const workflow = readFileSync(join(root, '.github', 'workflows', '_deploy.yml'), 'utf8');
  return [
    ...(['web', 'admin'] as const).flatMap((app) => targetProblems(app, configs[app].production, configs[app].staging)),
    ...deployLocalCheckProblems(workflow, configs),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkRepo(join(dirname(fileURLToPath(import.meta.url)), '..'));
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) process.exit(1);
  console.log('Worker configs OK: staging and production are apart, production routes unchanged.');
}

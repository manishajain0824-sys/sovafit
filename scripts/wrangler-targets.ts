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

export function checkRepo(root: string): string[] {
  const read = (app: string, file: string) => parseWranglerConfig(readFileSync(join(root, 'apps', app, file), 'utf8'));
  return (['web', 'admin'] as const).flatMap((app) => targetProblems(app, read(app, 'wrangler.jsonc'), read(app, 'wrangler.staging.jsonc')));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkRepo(join(dirname(fileURLToPath(import.meta.url)), '..'));
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) process.exit(1);
  console.log('Worker configs OK: staging and production are apart, production routes unchanged.');
}

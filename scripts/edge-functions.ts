import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Edge Functions to deploy: every directory under supabase/functions, except shared code (`_shared`, and any
// other `_`-prefixed directory) and test-only directories. `pnpm functions:deploy` and `pnpm functions:check` use this
// list (scripts/functions.sh), so a new function is never silently left out of a deploy. A function directory that
// can't be deployed fails the deploy instead of being skipped: it needs an index.ts and a [functions.<name>] section
// in supabase/config.toml (verify_jwt and the shared import map are set there).
// No relative imports, so plain `node scripts/edge-functions.ts` runs it (Node 24 strips the types).

const TEST_ONLY = new Set(['test', 'tests', '__tests__', 'test-helpers', 'test_helpers']);

export interface FunctionList {
  names: string[];
  problems: string[];
}

export function isExcluded(dir: string): boolean {
  return dir.startsWith('_') || dir.startsWith('.') || TEST_ONLY.has(dir) || dir.endsWith('.test-helper');
}

/** Function names that have a [functions.<name>] section in config.toml. */
export function configuredFunctions(configToml: string): Set<string> {
  return new Set([...configToml.matchAll(/^\s*\[functions\.([A-Za-z0-9_-]+)\]\s*$/gm)].map((m) => m[1] ?? ''));
}

export function listFunctions(functionsDir: string, configToml: string): FunctionList {
  const configured = configuredFunctions(configToml);
  const names: string[] = [];
  const problems: string[] = [];
  const dirs = readdirSync(functionsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !isExcluded(d.name))
    .map((d) => d.name)
    .sort();
  for (const name of dirs) {
    const before = problems.length;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) problems.push(`supabase/functions/${name}: not a valid function name (lower-case letters, digits and -).`);
    if (!existsSync(join(functionsDir, name, 'index.ts'))) problems.push(`supabase/functions/${name}: has no index.ts, so it can't be deployed. Add one, or prefix the directory with _ if it is shared code.`);
    if (!configured.has(name)) problems.push(`supabase/functions/${name}: no [functions.${name}] section in supabase/config.toml (set verify_jwt and import_map there).`);
    if (problems.length === before) names.push(name);
  }
  if (dirs.length === 0) problems.push('supabase/functions has no function directories.');
  for (const name of configured) {
    if (!dirs.includes(name)) problems.push(`supabase/config.toml has [functions.${name}] but supabase/functions/${name} does not exist.`);
  }
  return { names, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { names, problems } = listFunctions(join(root, 'supabase', 'functions'), readFileSync(join(root, 'supabase', 'config.toml'), 'utf8'));
  for (const p of problems) console.error(`::error::${p}`);
  if (problems.length) process.exit(1);
  console.log(names.join(' '));
}

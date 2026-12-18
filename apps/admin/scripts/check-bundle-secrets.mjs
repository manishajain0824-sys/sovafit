// Fails when a built admin bundle holds a Supabase secret key or a service_role token: the browser files must only
// ever carry the public key. Usage: node check-bundle-secrets.mjs <built folder>...
import { Buffer } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// The length keeps supabase-js's own "sb_secret_" prefix checks from matching.
const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{16,}/;
const JWT = /eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g;

function serviceRole(payload) {
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role === 'service_role';
  } catch {
    return false;
  }
}

/** The files under `dir` that hold a secret. Throws when `dir` doesn't exist. */
export function findSecrets(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .filter((file) => {
      const text = readFileSync(file, 'utf8');
      return SECRET_KEY.test(text) || [...text.matchAll(JWT)].some((m) => serviceRole(m[1]));
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) throw new Error('Name the built folder(s) to check.');
  const bad = dirs.flatMap(findSecrets);
  // File names only: never print the key into a CI log.
  for (const file of bad) process.stderr.write(`::error::Secret key in the admin bundle: ${file}\n`);
  if (bad.length > 0) process.exit(1);
  process.stdout.write(`No secret key in ${dirs.join(', ')}\n`);
}

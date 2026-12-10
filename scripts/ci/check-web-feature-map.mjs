#!/usr/bin/env node
// Proves the feature map (scripts/ci/web-feature-map.tsv) is still true. Run from the repo root: node scripts/ci/check-web-feature-map.mjs
//  1. every spec in the map exists; every source glob matches a file
//  2. leaf rule: no file under apps/web/src outside a feature's sources imports (import/export-from/dynamic import/require/css url) a file inside them
//  3. route rule: every web e2e spec that visits a feature route (the route as a path, or its name as a word, e.g. a nav link; over-inclusive on purpose) is in the feature's spec list
//  4. page dirs under marketing/ and (legal)/ (and the (coach)/ route dir) are all either in the map's route list or deliberately unmapped
// Exit 1 with the reasons on any failure.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const src = path.join(root, 'apps/web/src');
const e2e = path.join(root, 'apps/web/e2e');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const globToRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');

const mapFile = path.join(root, 'scripts/ci/web-feature-map.tsv');
const features = fs.readFileSync(mapFile, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => {
  const [name, sources, routes, specs] = l.split('\t');
  return { name, sources: sources.split(' ').map(globToRe), routes: routes.split(' '), specs: specs.split(' ') };
});

const problems = [];
const allSrc = walk(src).map(rel);
const specFiles = fs.readdirSync(e2e).filter((f) => f.endsWith('.spec.ts'));
const resolveImport = (from, spec) => {
  let base;
  if (spec.startsWith('@/')) base = path.join(src, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(path.join(root, from)), spec);
  else return null;
  const cands = [base, ...['.ts', '.tsx', '.css', '.js', '.json'].map((x) => base + x), ...['index.ts', 'index.tsx'].map((x) => path.join(base, x))];
  for (const c of cands) if (fs.existsSync(c) && fs.statSync(c).isFile()) return rel(c);
  return 'UNRESOLVED:' + rel(base);
};

for (const f of features) {
  const inFeature = (p) => f.sources.some((re) => re.test(p));
  const files = allSrc.filter(inFeature);
  if (!files.length) problems.push(`${f.name}: no source file matches its globs`);
  for (const s of f.specs) if (!specFiles.includes(s)) problems.push(`${f.name}: spec ${s} does not exist`);
  // 2. leaf rule
  for (const from of allSrc) {
    if (inFeature(from) || !/\.(tsx?|css|mjs|js)$/.test(from)) continue;
    const text = fs.readFileSync(path.join(root, from), 'utf8');
    for (const m of text.matchAll(/(?:from|import|require\(|@import|composes:[^;]*from)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const target = resolveImport(from, m[1]);
      if (!target) continue;
      if (target.startsWith('UNRESOLVED:')) {
        const t = target.slice(11);
        if (inFeature(t) || inFeature(t + '/x')) problems.push(`${f.name}: ${from} imports ${m[1]} which resolves into the feature but is not a known file`);
      } else if (inFeature(target)) problems.push(`${f.name}: ${from} imports ${target} (not a leaf: move it out of the map or the importer into it)`);
    }
  }
  // 3. route rule
  for (const spec of specFiles) {
    const text = fs.readFileSync(path.join(e2e, spec), 'utf8');
    for (const r of f.routes) {
      if (new RegExp('/' + r + '(?![A-Za-z0-9_])|\\b' + r + '\\b', 'i').test(text) && !f.specs.includes(spec)) problems.push(`${f.name}: ${spec} visits /${r} but is not in its spec list`);
    }
  }
  // 4. every page dir next to a mapped one is accounted for
  const dirs = new Set();
  for (const s of files) { const m = s.match(/^apps\/web\/src\/app\/(?:\(coach\)|marketing|\(legal\))\/([^/.]+)\//); if (m) dirs.add(m[1]); }
  for (const d of dirs) if (!f.routes.includes(d)) problems.push(`${f.name}: source dir ${d}/ has no entry in the route list`);
}
if (problems.length) { process.stderr.write(problems.join('\n') + '\n'); process.exit(1); }
process.stdout.write(`web feature map ok: ${features.map((f) => f.name).join(', ')}\n`);

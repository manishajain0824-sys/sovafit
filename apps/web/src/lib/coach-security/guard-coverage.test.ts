import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Coach sign-in security is enforced by requireCoach (lib/auth.ts). Hiding things in the UI is not enough: every coach
// page and every exported coach server action must call it, so a password-only session is stopped on the server.
// The files are parsed (TypeScript's own parser), so comments and strings don't count as calls.

const SRC = join(__dirname, '..', '..');
const COACH = join(SRC, 'app', '(coach)');
const PAGE_DATA = join(SRC, 'lib', 'page-data.ts');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** Names called anywhere inside `node` (`requireCoach()`, `getClient(id)` …). */
function calledNames(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) names.add(n.expression.text);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return names;
}

const isExported = (n: ts.Node) =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Every exported function, as [name, body]: `export (async) function x` and `export const x = (async) (…) => …`. */
function exportedFunctions(sf: ts.SourceFile): Array<[string, ts.Node]> {
  const out: Array<[string, ts.Node]> = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && isExported(st) && st.name && st.body) out.push([st.name.text, st.body]);
    if (ts.isVariableStatement(st) && isExported(st)) {
      for (const d of st.declarationList.declarations) {
        let init = d.initializer;
        // `cache(async () => …)` and similar wrappers: look inside the call.
        while (init && ts.isCallExpression(init) && init.arguments[0]) init = init.arguments[0];
        if (ts.isIdentifier(d.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) out.push([d.name.text, init.body]);
      }
    }
  }
  return out;
}

/** Names this file imports from '@/lib/page-data'. */
function pageDataImports(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== '@/lib/page-data') continue;
    const bindings = st.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) for (const el of bindings.elements) names.add(el.name.text);
  }
  return names;
}

// Pages that only redirect to another coach page (which checks) and show no data.
const REDIRECT_ONLY = ['corrective/page.tsx'];

describe('requireCoach guards the whole coach site', () => {
  const files = walk(COACH);

  it('every page-data helper calls requireCoach', () => {
    const missing = exportedFunctions(parse(PAGE_DATA)).filter(([, body]) => !calledNames(body).has('requireCoach')).map(([n]) => n);
    expect(missing).toEqual([]);
  });

  it('every coach page calls requireCoach, or a page-data helper (which does)', () => {
    const missing = files
      .filter((f) => f.endsWith('page.tsx') && !REDIRECT_ONLY.includes(relative(COACH, f)))
      .filter((f) => {
        const sf = parse(f);
        const called = calledNames(sf);
        if (called.has('requireCoach')) return false;
        return ![...pageDataImports(sf)].some((n) => called.has(n));
      });
    expect(missing.map((f) => relative(COACH, f))).toEqual([]);
  });

  it('every exported coach server action calls requireCoach', () => {
    const missing: string[] = [];
    // Only files that say 'use server' anywhere can start with it, so only they are parsed: parsing every coach file
    // (hundreds) took over 5 s on a loaded machine (30 Dec). The check below still reads the first statement.
    for (const f of files.filter((p) => /\.tsx?$/.test(p) && !p.includes('.test.') && readFileSync(p, 'utf8').includes('use server'))) {
      const sf = parse(f);
      const directive = sf.statements[0];
      const isServer = directive && ts.isExpressionStatement(directive) && ts.isStringLiteral(directive.expression) && directive.expression.text === 'use server';
      if (!isServer) continue;
      for (const [name, body] of exportedFunctions(sf)) if (!calledNames(body).has('requireCoach')) missing.push(`${relative(COACH, f)}: ${name}`);
    }
    expect(missing).toEqual([]);
  });

  it('the checker itself sees arrow-function actions and ignores comments', () => {
    const sf = ts.createSourceFile('x.ts', `'use server';\n// requireCoach()\nexport const a = async () => { /* requireCoach() */ return 1; };\nexport async function b() { await requireCoach(); }`, ts.ScriptTarget.Latest, true);
    const found = exportedFunctions(sf).map(([n, body]) => [n, calledNames(body).has('requireCoach')]);
    expect(found).toEqual([['a', false], ['b', true]]);
  });

  it('the service-role store is never imported by browser code', () => {
    const offenders = walk(SRC)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return /^'use client';/m.test(text) && /coach-security\/store/.test(text);
      });
    expect(offenders.map((f) => relative(SRC, f))).toEqual([]);
  });
});

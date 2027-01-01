import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SHELL_PAGES } from '@/lib/static-pages';

// Coach shell pages (app/(coach-shell)) are built once and served by worker.ts to everyone, without Next.js: anything
// that reads the session or the request on the server would either break the build-time page or put one coach's data
// into the page everyone gets. So these files (and the browser modules they read data through) may not call
// createServerSupabase, cookies() / headers(), requireCoach, nor hold server actions, nor import server-only modules.
// The data is read in the browser with the coach's own token (RLS); the gate is lib/coach-gate. Files are parsed with
// TypeScript's own parser, so comments and strings don't count.

const SRC = join(__dirname, '..', '..');
const SHELL = join(SRC, 'app', '(coach-shell)');
const BROWSER_DATA = [
  ...['activity-data.ts', 'billing-read.ts', 'home-data.ts', 'assessment-reads.ts', 'coach-home.ts', 'home-live.ts', 'flag-changes.ts', 'form-pins.ts', 'log-page-data.ts', 'log-shell-paths.ts', 'logs.ts', 'training-now.ts', 'weight-each.ts', 'page-refresh.tsx'].map((f) => join(SRC, 'lib', f)),
  join(SRC, 'app', '(coach)', 'clients', '[clientId]', 'assessments', 'load.ts'),
  join(SRC, 'app', '(coach)', 'clients', '[clientId]', 'client.ts'),
  ...walk(join(SRC, 'lib', 'coach-gate')),
  // Sova's drawer is in every coach page's chrome, shell pages too: it reads and sends in the browser.
  ...walk(join(SRC, 'lib', 'sova')),
  ...walk(join(SRC, 'components', 'sova')),
  ...walk(join(SRC, 'lib', 'home-v2')),
  // The client page's shell (client-shell/) reads through these too.
  join(SRC, 'lib', 'avatar-sign.ts'),
  join(SRC, 'lib', 'forms.ts'),
  join(SRC, 'lib', 'client-shell-paths.ts'),
  join(SRC, 'lib', 'client-shell-nav.ts'),
  join(SRC, 'lib', 'client-page-refresh.tsx'),
  join(SRC, 'lib', 'cookie-value.ts'),
  join(SRC, 'lib', 'client-shell-actions.ts'),
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const BANNED_CALLS = new Set(['createServerSupabase', 'cookies', 'headers', 'draftMode', 'requireCoach', 'connection']);
const BANNED_IMPORTS = [
  '@/lib/supabase/server',
  'next/headers',
  'server-only',
  '@/lib/auth',
  '@/lib/billing',
  '@/lib/avatar-url',
  '@/lib/page-data',
  '@/lib/coach-security/server',
  '@/lib/coach-security/store',
];

/** Everything in a file that would make a shell page server-dependent. */
function offences(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const first = sf.statements[0];
  if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'use server') out.push("'use server' file");
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && BANNED_IMPORTS.includes(n.moduleSpecifier.text) && !n.importClause?.isTypeOnly) {
      out.push(`imports ${n.moduleSpecifier.text}`);
    }
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
      if (name && BANNED_CALLS.has(name) && (ts.isIdentifier(callee) || name === 'createServerSupabase' || name === 'requireCoach')) out.push(`calls ${name}()`);
      if (ts.isIdentifier(callee) && callee.text === 'import' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && BANNED_IMPORTS.includes(n.arguments[0].text)) out.push(`imports ${n.arguments[0].text}`);
    }
    // An inline server action: a function body starting with 'use server'.
    if ((ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && n.body && ts.isBlock(n.body)) {
      const s = n.body.statements[0];
      if (s && ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === 'use server') out.push("inline 'use server'");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('coach shell pages stay static (no server reads)', () => {
  const files = [...walk(SHELL), ...BROWSER_DATA].filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'));

  it('no createServerSupabase, cookies(), headers(), requireCoach, server actions or server-only imports', () => {
    const found = files.flatMap((f) => offences(parse(f)).map((o) => `${relative(SRC, f)}: ${o}`));
    expect(found).toEqual([]);
  });

  it('the shell layout is force-static and gates every page in the browser', () => {
    const layout = readFileSync(join(SHELL, 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/export const dynamic = 'force-static'/);
    expect(readFileSync(join(SHELL, 'shell-layout.tsx'), 'utf8')).toMatch(/useCoachGate\(\)/);
  });

  it('every SHELL_PAGES path is a page here, and not also a server-rendered coach page', () => {
    for (const path of SHELL_PAGES) {
      expect(existsSync(join(SHELL, path.slice(1), 'page.tsx')), `${path} in (coach-shell)`).toBe(true);
      expect(existsSync(join(SRC, 'app', '(coach)', path.slice(1), 'page.tsx')), `${path} not in (coach)`).toBe(false);
    }
  });

  it('the checker itself catches each kind and ignores comments and strings', () => {
    const sf = ts.createSourceFile(
      'x.tsx',
      `import { cookies } from 'next/headers';\nimport type { X } from '@/lib/auth';\n// requireCoach()\nconst s = 'cookies()';\nasync function a() { 'use server'; await cookies(); }\nexport default async function P() { await createServerSupabase(); }`,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    expect(offences(sf)).toEqual(['imports next/headers', "inline 'use server'", 'calls cookies()', 'calls createServerSupabase()']);
  });
});

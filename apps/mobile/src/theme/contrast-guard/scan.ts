/**
 * Static Light/Dark contrast check for the mobile source (test-only; nothing in the app imports this).
 *
 * It reads each .tsx file, follows the JSX tree and, for every element whose style sets a text colour (`color`, or a
 * type role such as text('button'), which carries ink or text2), finds the nearest background set in the same file
 * (its own backgroundColor, else an ancestor's) and checks the WCAG contrast of that text on that background in BOTH
 * themes. That is what catches an ink label on an ivory pill (palette.brandDot stays ivory in Dark while ink turns
 * ivory too). `color={…}` props on icons are held to 3 : 1.
 *
 * It is a heuristic: colours it can't name (props, computed values, other files' components) are skipped, and
 * conditional styles count every branch. Reviewed exceptions live in allowlist.ts.
 */
import { contrastRatio, typeScale, type TypeRole } from '@caltracker/design-tokens';
import ts from 'typescript';

export type Mode = 'light' | 'dark';
/** A colour as drawn in each theme, with the source text it came from (for messages and the allowlist). */
export type Pair = {
  light: string;
  dark: string;
  label: string;
  /** The conditions this colour applies under (`selected` → true), so `on ? fill : none` text and fill pair up. */
  when?: Readonly<Record<string, boolean>>;
};
/** Named colours the source can refer to: `palette.ink`, `photoCard.bg`, `white`… (built from theme.ts in the test). */
export type ColourTable = Record<string, Pair>;

export type Hit = {
  file: string;
  line: number;
  fg: string;
  bg: string;
  mode: Mode;
  ratio: number;
  min: number;
  /** `file: fg on bg`, the allowlist key. */
  key: string;
};

export type StyleInfo = { bg?: Pair[]; fg?: Pair[] };

const TEXT_MIN = 4.5;
const ICON_MIN = 3;

function roleColour(role: TypeRole, table: ColourTable): Pair | undefined {
  const t = typeScale[role];
  const token = role === 'hand' ? 'magentaDeep' : t.muted ? 'text2' : 'ink';
  const p = table[`palette.${token}`];
  return p && { ...p, label: `text('${role}')` };
}

function alpha(c: string): number {
  const m = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/i.exec(c.trim());
  return m ? Number(m[1]) : c.trim() === 'transparent' ? 0 : 1;
}

const opaque = (p: Pair) => alpha(p.light) === 1 && alpha(p.dark) === 1;

/** Whether two known answers can't both hold: `on` vs `!on`, or `x === 'a'` and `x === 'b'` both true. */
function conflicts(k1: string, v1: boolean, k2: string, v2: boolean): boolean {
  if (k1 === k2) return v1 !== v2;
  if (!v1 || !v2) return false;
  const a = /^(.+?) === (.+)$/.exec(k1);
  const b = /^(.+?) === (.+)$/.exec(k2);
  return !!a && !!b && a[1] === b[1] && a[2] !== b[2];
}

/** Whether a colour's conditions fit what is known (`known` is another colour's or the JSX branch's). */
export function fits(when: Pair['when'], known: Pair['when']): boolean {
  return Object.entries(when ?? {}).every(([k, v]) => Object.entries(known ?? {}).every(([k2, v2]) => !conflicts(k, v, k2, v2)));
}

/** Two colours can meet unless they hang on answers that can't both hold. */
const compatible = (a: Pair, b: Pair) => fits(a.when, b.when);

/** Marks colours as applying only when `cond` is `value` (dropping any that already need the opposite answer). */
function tag(ps: Pair[] | undefined, cond: string, value: boolean): Pair[] {
  return (ps ?? []).filter((p) => p.when?.[cond] !== !value).map((p) => ({ ...p, when: { ...p.when, [cond]: value } }));
}

/** Parses a file and reads its StyleSheets, style variables and useTheme() colour names. */
function read(file: string, source: string, table: ColourTable, sheets: Record<string, StyleInfo>) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const local: Record<string, StyleInfo> = {};
  const vars = new Map<string, ts.Expression>();
  /** Names bound to useTheme().colors in this file (`colors`, `c`, `theme.colors`). */
  const themeColourNames = new Set<string>(['theme.colors']);

  const nameOf = (e: ts.Expression): string | undefined => {
    if (ts.isIdentifier(e)) return e.text;
    if (ts.isPropertyAccessExpression(e)) {
      const o = nameOf(e.expression);
      return o === undefined ? undefined : `${o}.${e.name.text}`;
    }
    return undefined;
  };

  const colour = (e: ts.Expression): Pair[] => {
    e = strip(e);
    if (ts.isConditionalExpression(e)) {
      const [c, neg] = condition(e.condition);
      return [...tag(colour(e.whenTrue), c, !neg), ...tag(colour(e.whenFalse), c, neg)];
    }
    if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.BarBarToken || e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
      return [...colour(e.left), ...colour(e.right)];
    }
    const n = nameOf(e);
    if (n === undefined) return [];
    if (table[n]) return [{ ...table[n], label: n }];
    if (ts.isPropertyAccessExpression(e)) {
      const o = nameOf(e.expression);
      if (o !== undefined && themeColourNames.has(o)) {
        const p = table[`palette.${e.name.text}`];
        if (p) return [{ ...p, label: n }];
      }
    }
    return [];
  };

  const strip = (e: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    return e;
  };

  const conjuncts = (e: ts.Expression): ts.Expression[] => {
    e = strip(e);
    return ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? [...conjuncts(e.left), ...conjuncts(e.right)] : [e];
  };

  /** A condition's source text without `!` (and whether it was negated), so `on` and `!on` are one question. */
  const condition = (e: ts.Expression): [string, boolean] => {
    e = strip(e);
    if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.ExclamationToken) {
      const [c, neg] = condition(e.operand);
      return [c, !neg];
    }
    return [e.getText(sf).replace(/\s+/g, ' '), false];
  };

  const objectStyle = (o: ts.ObjectLiteralExpression, depth: number): StyleInfo => {
    let info: StyleInfo = {};
    for (const p of o.properties) {
      if (ts.isSpreadAssignment(p)) info = apply(info, p.expression, depth + 1);
      else if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
        const k = p.name.text;
        if (k === 'backgroundColor') {
          const c = colour(p.initializer);
          info = { ...info, bg: c.length ? c : undefined };
        } else if (k === 'color') {
          const c = colour(p.initializer);
          info = { ...info, fg: c.length ? c : undefined };
        }
      }
    }
    return info;
  };

  const branchProp = (acc: Pair[] | undefined, yes: Pair[] | undefined, no: Pair[] | undefined, cond: string, neg: boolean): Pair[] | undefined => {
    const t = yes ?? acc;
    const f = no ?? acc;
    if (!t && !f) return undefined;
    return [...tag(t, cond, !neg), ...tag(f, cond, neg)];
  };

  /** One style entry laid over `acc` (later wins). `c ? A : B` and `c && A` keep both outcomes, tagged with `c`. */
  const apply = (acc: StyleInfo, raw: ts.Expression, depth: number): StyleInfo => {
    const e = strip(raw);
    let cond: ts.Expression | undefined;
    let yes: ts.Expression | undefined;
    let no: ts.Expression | undefined;
    if (ts.isConditionalExpression(e)) [cond, yes, no] = [e.condition, e.whenTrue, e.whenFalse];
    else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) [cond, yes] = [e.left, e.right];
    if (cond && yes) {
      const c0 = strip(cond);
      // `a && b && X`: X needs both; without X, nothing new is known.
      if (!no && ts.isBinaryExpression(c0) && c0.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        const a = style(yes, depth + 1);
        const parts = conjuncts(c0).map(condition);
        const all = (ps?: Pair[]) => parts.reduce((x, [c, neg]) => tag(x, c, !neg), ps ?? []);
        return { bg: a.bg ? [...all(a.bg), ...(acc.bg ?? [])] : acc.bg, fg: a.fg ? [...all(a.fg), ...(acc.fg ?? [])] : acc.fg };
      }
      const [c, neg] = condition(cond);
      const a = style(yes, depth + 1);
      const b = no ? style(no, depth + 1) : {};
      return { bg: branchProp(acc.bg, a.bg, b.bg, c, neg), fg: branchProp(acc.fg, a.fg, b.fg, c, neg) };
    }
    if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.BarBarToken || e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
      const a = style(e.left, depth + 1);
      const b = style(e.right, depth + 1);
      const either = (x?: Pair[], y?: Pair[]) => (x || y ? [...(x ?? acc.bg ?? []), ...(y ?? [])] : undefined);
      return { bg: either(a.bg, b.bg) ?? acc.bg, fg: a.fg || b.fg ? [...(a.fg ?? acc.fg ?? []), ...(b.fg ?? [])] : acc.fg };
    }
    const x = style(e, depth + 1);
    return { bg: x.bg ?? acc.bg, fg: x.fg ?? acc.fg };
  };

  const style = (raw: ts.Expression | undefined, depth = 0): StyleInfo => {
    if (!raw || depth > 8) return {};
    const e = strip(raw);
    if (ts.isArrayLiteralExpression(e)) {
      return e.elements.reduce<StyleInfo>((acc, el) => apply(acc, ts.isSpreadElement(el) ? el.expression : el, depth), {});
    }
    if (ts.isObjectLiteralExpression(e)) return objectStyle(e, depth);
    if (ts.isConditionalExpression(e) || ts.isBinaryExpression(e)) return apply({}, e, depth);
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) {
      if (ts.isBlock(e.body)) {
        let ret: ts.Expression | undefined;
        e.body.forEachChild(function find(n) {
          if (ts.isReturnStatement(n) && n.expression) ret = n.expression;
          else if (!ts.isFunctionLike(n)) n.forEachChild(find);
        });
        return style(ret, depth + 1);
      }
      return style(e.body, depth + 1);
    }
    if (ts.isCallExpression(e)) {
      const a = e.arguments[0];
      if (a && ts.isStringLiteralLike(a) && a.text in typeScale) {
        const p = roleColour(a.text as TypeRole, table);
        return p ? { fg: [p] } : {};
      }
      return {};
    }
    const n = nameOf(e);
    if (n !== undefined) {
      if (local[n]) return local[n];
      if (sheets[n]) return sheets[n];
      const v = ts.isIdentifier(e) ? vars.get(n) : undefined;
      if (v) return style(v, depth + 1);
    }
    return {};
  };

  // StyleSheets, local style variables and useTheme() colour names.
  sf.forEachChild(function collect(n) {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const init = strip(n.initializer);
      if (ts.isIdentifier(n.name)) {
        if (ts.isCallExpression(init) && nameOf(init.expression) === 'StyleSheet.create' && init.arguments[0] && ts.isObjectLiteralExpression(init.arguments[0])) {
          for (const p of init.arguments[0].properties) {
            if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && ts.isObjectLiteralExpression(strip(p.initializer))) {
              local[`${n.name.text}.${p.name.text}`] = objectStyle(strip(p.initializer) as ts.ObjectLiteralExpression, 0);
            }
          }
        } else if (ts.isCallExpression(init) && nameOf(init.expression) === 'useTheme') {
          themeColourNames.add(`${n.name.text}.colors`);
        } else if (ts.isPropertyAccessExpression(init) && ts.isCallExpression(init.expression) && nameOf(init.expression.expression) === 'useTheme' && init.name.text === 'colors') {
          themeColourNames.add(n.name.text);
        } else if (!vars.has(n.name.text)) {
          vars.set(n.name.text, init);
        }
      } else if (ts.isObjectBindingPattern(n.name) && ts.isCallExpression(init) && nameOf(init.expression) === 'useTheme') {
        for (const el of n.name.elements) {
          const prop = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : ts.isIdentifier(el.name) ? el.name.text : undefined;
          if (prop === 'colors' && ts.isIdentifier(el.name)) themeColourNames.add(el.name.text);
        }
      }
    }
    n.forEachChild(collect);
  });

  return { sf, sheets: local, style, colour, condition, conjuncts };
}

/** Scans one file. `sheets` holds StyleSheets exported by other files (`foodText.title`), keyed `name.key`. */
export function scanSource(file: string, source: string, table: ColourTable, sheets: Record<string, StyleInfo> = {}): Hit[] {
  const { sf, style, colour, condition, conjuncts } = read(file, source, table, sheets);
  type Ctx = Readonly<Record<string, boolean>>;
  /** Drops colours that need the opposite of what is known where the element is drawn (`done ? <A/> : <B/>`). */
  const within = (ps: Pair[], ctx: Ctx) => ps.filter((p) => fits(p.when, ctx));
  const knowing = (ctx: Ctx, cond: ts.Expression, value: boolean): Ctx => {
    const parts = conjuncts(cond);
    if (parts.length > 1 && !value) return ctx;
    return parts.reduce<Ctx>((acc, part) => {
      const [c, neg] = condition(part);
      return { ...acc, [c]: neg ? !value : value };
    }, ctx);
  };
  // Walk the JSX with the stack of backgrounds above each element.
  const hits: Hit[] = [];
  const seen = new Set<string>();
  const check = (fgs: Pair[], bgs: Pair[], min: number, node: ts.Node) => {
    for (const fg of fgs) {
      for (const bg of bgs) {
        if (!compatible(fg, bg)) continue;
        for (const mode of ['light', 'dark'] as const) {
          const ratio = contrastRatio(fg[mode], bg[mode]);
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          const id = `${line}|${fg.label}|${bg.label}|${mode}|${min}`;
          if (ratio < min && !seen.has(id)) {
            seen.add(id);
            hits.push({ file, line, fg: fg.label, bg: bg.label, mode, ratio: Math.round(ratio * 100) / 100, min, key: `${file}: ${fg.label} on ${bg.label}` });
          }
        }
      }
    }
  };

  const attr = (el: ts.JsxOpeningLikeElement, name: string): ts.Expression | undefined => {
    for (const a of el.attributes.properties) {
      if (ts.isJsxAttribute(a) && ts.isIdentifier(a.name) && a.name.text === name && a.initializer && ts.isJsxExpression(a.initializer)) return a.initializer.expression;
    }
    return undefined;
  };

  const visit = (n: ts.Node, bgStack: (Pair[] | null)[], ctx: Ctx) => {
    if (ts.isConditionalExpression(n)) {
      visit(n.condition, bgStack, ctx);
      visit(n.whenTrue, bgStack, knowing(ctx, n.condition, true));
      visit(n.whenFalse, bgStack, knowing(ctx, n.condition, false));
      return;
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      visit(n.left, bgStack, ctx);
      visit(n.right, bgStack, knowing(ctx, n.left, true));
      return;
    }
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      const raw = style(attr(open, 'style'));
      const s = { bg: raw.bg && within(raw.bg, ctx), fg: raw.fg && within(raw.fg, ctx) };
      // A see-through background (scrim, veil) hides what is behind it: stop looking further up.
      const own = s.bg ? (s.bg.every(opaque) ? s.bg : null) : undefined;
      const stack = own === undefined ? bgStack : [...bgStack, own];
      const top = stack.length ? stack[stack.length - 1] : null;
      const nearest = top && within(top, ctx);
      if (nearest && s.fg) check(s.fg, nearest, TEXT_MIN, open);
      const icon = attr(open, 'color');
      if (nearest && icon) check(within(colour(icon), ctx), nearest, ICON_MIN, open);
      if (ts.isJsxElement(n)) n.children.forEach((c) => visit(c, stack, ctx));
      // Elements passed as props (icon={<Icon …/>}) are drawn wherever that component puts them: background unknown.
      open.attributes.properties.forEach((a) => visit(a, [...stack, null], ctx));
      return;
    }
    n.forEachChild((c) => visit(c, bgStack, ctx));
  };
  visit(sf, [], {});
  return hits;
}

/** The StyleSheets a file exports (`export const foodText = StyleSheet.create(…)`), for other files to resolve. */
export function exportedSheets(file: string, source: string, table: ColourTable): Record<string, StyleInfo> {
  const names = new Set([...source.matchAll(/export const (\w+) = StyleSheet\.create/g)].map((m) => m[1]));
  if (!names.size) return {};
  const { sheets } = read(file, source, table, {});
  return Object.fromEntries(Object.entries(sheets).filter(([k]) => names.has(k.split('.')[0])));
}

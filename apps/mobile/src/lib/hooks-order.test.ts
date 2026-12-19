import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Rules of hooks, by source (no render library here and no react-hooks lint rule): in a top-level component, no hook may
 * run after an early return, or React throws "Rendered fewer hooks than expected" when that return starts or stops
 * firing (phone check: Edit meal → Delete meal crashed, food/meal.tsx).
 * Reads the 2-space-indented body of each top-level `function Name(` (capitalised = component, or use* = hook); an
 * early return is `  if (...) return` or a `    return` directly inside a top-level `  if (` block.
 */
export function hooksAfterEarlyReturn(source: string): string[] {
  const lines = source.split('\n');
  const found: string[] = [];
  let inFn: string | null = null;
  let returned = false;
  let inIf = false;
  for (const [i, line] of lines.entries()) {
    const start = /^(?:export (?:default )?)?function ([A-Z]\w*|use[A-Z]\w*)\(/.exec(line);
    if (start) {
      inFn = start[1]!;
      returned = false;
      inIf = false;
      continue;
    }
    if (inFn === null) continue;
    if (line === '}') {
      inFn = null;
      continue;
    }
    if (/^ {2}\S/.test(line)) {
      inIf = /^ {2}(?:if \(|\} else)/.test(line) && line.trimEnd().endsWith('{');
      if (/^ {2}if \(.*\)\s*return\b/.test(line)) returned = true;
      if (returned && /^ {2}(?:(?:const|let) [^=]+=\s*)?(?:React\.)?use[A-Z]\w*\(/.test(line)) found.push(`${inFn}:${i + 1}`);
    } else if (inIf && /^ {4}return\b/.test(line)) {
      returned = true;
    }
  }
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [p] : [];
  });
}

describe('hooksAfterEarlyReturn', () => {
  it('finds a hook after an early return, either form', () => {
    const one = ['export default function MealScreen() {', '  const a = useState(1);', '  if (!food) return null;', '  const saving = useRef(false);', '  return null;', '}'];
    expect(hooksAfterEarlyReturn(one.join('\n'))).toEqual(['MealScreen:4']);
    const block = ['function Card() {', '  if (gone) {', '    return <Text />;', '  }', '  useEffect(() => {}, []);', '  return null;', '}'];
    expect(hooksAfterEarlyReturn(block.join('\n'))).toEqual(['Card:5']);
  });

  it('allows hooks above the returns, and returns inside nested functions', () => {
    const ok = [
      'export default function MealScreen() {',
      '  const saving = useRef(false);',
      '  function save() {',
      '    return 1;',
      '  }',
      '  const leave = () => {',
      '    return 2;',
      '  };',
      '  const x = useMemo(() => 1, []);',
      '  if (!food) return null;',
      '  return <View />;',
      '}',
    ];
    expect(hooksAfterEarlyReturn(ok.join('\n'))).toEqual([]);
  });
});

describe('phone app: no hook after an early return', () => {
  it('in any screen or component', () => {
    const root = join(__dirname, '..');
    const bad = sources(root).flatMap((p) => hooksAfterEarlyReturn(readFileSync(p, 'utf8')).map((at) => `${relative(root, p)} ${at}`));
    expect(bad).toEqual([]);
  });
});

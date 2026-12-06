import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

// iOS (Fabric RCTImageComponentView) only switches an image to template mode when it loads. If tintColor is removed
// from a reused <Image> whose source did not change, the image stays a template and paints in the default tint
// (system blue): build 13 showed an earned Zoo sticker as a flat blue silhouette. So every <Image> that sets tintColor
// must carry a key, giving it a native view of its own that is never shared with an untinted branch.
const SRC = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx$/.test(e.name) ? [p] : [];
  });
}

/** Each `<Image ... />` (or `<Image ...>`) element's opening tag. */
function imageTags(src: string): string[] {
  const out: string[] = [];
  const re = /<Image\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    out.push(src.slice(m.index, i + 1));
  }
  return out;
}

it('every tinted <Image> has its own key', () => {
  const hits = files(SRC).flatMap((f) =>
    imageTags(readFileSync(f, 'utf8'))
      .filter((tag) => /\btintColor\b/.test(tag) && !/\bkey=/.test(tag))
      .map((tag) => `${relative(SRC, f)}: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`),
  );
  expect(hits).toEqual([]);
});

it('the locked and earned sticker images use different keys', () => {
  const tags = imageTags(readFileSync(join(__dirname, 'sticker.tsx'), 'utf8'));
  const keys = tags.map((t) => /\bkey=\{`([^`]*)`\}/.exec(t)?.[1]);
  expect(keys).toEqual(['${stickerKey}-locked', '${stickerKey}-art']);
});

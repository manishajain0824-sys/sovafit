import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Polish audit group A: every transparent bottom sheet uses the one BottomSheet shell, so the scrim fades in place
// (never slides with the sheet), there is one themed dim, Reduce Motion only fades, and VoiceOver can escape it.
const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

const SHEETS = [
  'components/ui/menu-sheet.tsx',
  'components/community/profile-card-sheet.tsx',
  'components/stickers/sticker-sheet.tsx',
  'components/food/when-picker.tsx',
  'components/log-v2/history-sheet.tsx',
  'components/log/log-sheets.tsx',
];

describe('the BottomSheet shell', () => {
  const shell = read('components/ui/bottom-sheet.tsx');
  it('draws no Modal animation of its own: the scrim fades and the sheet slides separately', () => {
    expect(shell).toContain('animationType="none"');
    expect(shell).toContain('transparent');
    expect(shell).not.toMatch(/animationType=\{/);
  });
  it('animates on the native driver', () => {
    expect(shell).toContain('useNativeDriver: true');
    expect(shell).not.toContain('useNativeDriver: false');
  });
  it('uses the one themed scrim colour (Light and Dark tokens)', () => {
    expect(shell).toContain('palette.scrim');
    expect(shell).not.toMatch(/opacity: stickerTheme\.scrimOpacity|palette\.text2|palette\.onBrand/);
  });
  it('keeps the scrim a sibling of the sheet (VoiceOver reaches the rows) and makes the sheet modal and escapable', () => {
    expect(shell).toContain('accessibilityViewIsModal');
    expect(shell).toContain('onAccessibilityEscape');
    expect(shell).toMatch(/<Animated\.View[^>]*style=\{\[StyleSheet\.absoluteFill/);
  });
  it('follows Reduce Motion and the bottom safe area', () => {
    expect(shell).toContain('useReduceMotion');
    expect(shell).toContain('sheetMotion(');
    expect(shell).toContain('useSafeAreaInsets');
    expect(shell).toContain('sheetBottomPad(');
  });
  it('offers drag to dismiss, on the whole sheet or only its grab-bar strip', () => {
    expect(shell).toContain('PanResponder');
    expect(shell).toContain('sheetDragRelease(');
    expect(shell).toContain("dragToDismiss === 'handle'");
  });
  it('is exported from the kit', () => {
    expect(read('components/ui/index.ts')).toContain("from './bottom-sheet'");
  });
});

describe('every transparent bottom sheet uses the shell', () => {
  for (const f of SHEETS) {
    it(f, () => {
      const s = read(f);
      expect(s).toContain('<BottomSheet');
      // No sheet animates its own Modal any more (the slide carried the dark scrim up with it).
      expect(s).not.toMatch(/transparent animationType=/);
      expect(s).not.toMatch(/animationType=\{reduceMotion/);
      // No per-sheet dim: no opaque text2 backdrop, no 0.4 black.
      expect(s).not.toMatch(/backdrop: \{[^}]*palette\.text2/);
      expect(s).not.toMatch(/scrim: \{[^}]*(stickerTheme\.scrimOpacity|palette\.scrim)/);
    });
  }
  it('the sheets with a grab bar close on a swipe down (audit A7)', () => {
    for (const f of ['components/ui/menu-sheet.tsx', 'components/community/profile-card-sheet.tsx', 'components/food/when-picker.tsx']) expect(read(f)).toMatch(/\bdragToDismiss\b(?!=)/);
    // The History sheet scrolls up and down, so only its grab-bar strip drags.
    expect(read('components/log-v2/history-sheet.tsx')).toContain('dragToDismiss="handle"');
  });
  it('the page-sheet Finish sheet stays a page sheet', () => {
    expect(read('components/log/log-sheets.tsx')).toContain('presentationStyle="pageSheet"');
  });
});

describe('existing testIDs stay (Maestro flows)', () => {
  const ids: Record<string, string[]> = {
    'components/ui/menu-sheet.tsx': ['menu-grab-bar', 'menu-popover', 'cancelTestID'],
    'components/community/profile-card-sheet.tsx': ['profile-card-sheet', 'profile-card-scrim', 'profile-card-close'],
    'components/stickers/sticker-sheet.tsx': ['sticker-sheet', 'sheet-close'],
    'components/food/when-picker.tsx': ['when-sheet', 'when-close', 'when-done'],
    'components/log-v2/history-sheet.tsx': ['history-sheet', 'history-close'],
    'components/log/log-sheets.tsx': ['substitute-sheet', 'substitute-cancel', 'testID={testID}'],
  };
  for (const [f, list] of Object.entries(ids)) {
    it(f, () => {
      const s = read(f);
      for (const id of list) expect(s).toContain(id);
    });
  }
});

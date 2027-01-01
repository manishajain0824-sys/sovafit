import { readdirSync, readFileSync } from 'node:fs';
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
  'components/food/log-when-sheet.tsx',
  'components/log-v2/history-sheet.tsx',
  'components/log/log-sheets.tsx',
  'components/log/swap-sheet.tsx',
];

// Every sheet that pulls closed from anywhere on it: its rows have to scroll by the shared rule.
const WHOLE_SHEET_PULLS = [
  'components/ui/menu-sheet.tsx',
  'components/community/profile-card-sheet.tsx',
  'components/food/when-picker.tsx',
  'components/food/plan-list.tsx',
  'components/food/my-plan-parts.tsx',
  'components/messages/chat-action-sheets.tsx',
  'components/log-v2/amrap-parts.tsx',
  'components/today/assistant-notice.tsx',
  'components/year-recap/offer.tsx',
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
  it('hides the scrim from VoiceOver (the escape gesture and the sheet close it; no second "Close")', () => {
    expect(shell).toMatch(/<Pressable[^>]*accessibilityElementsHidden[^>]*importantForAccessibility="no"/);
  });
  it('starts sliding only once the sheet is measured', () => {
    expect(shell).toContain('sheetReadyToEnter(');
  });
  it('tells the caller once it has fully gone on Android too (iOS: the Modal onDismiss)', () => {
    expect(shell).toMatch(/Platform\.OS !== 'ios'\) onDismiss/);
  });
  it('offers drag to dismiss, on the whole sheet or only its grab-bar strip', () => {
    expect(shell).toContain('PanResponder');
    // The release rule (distance or flick) runs inside the shared pull the shell hands to its PanResponder.
    expect(shell).toContain('sheetPulls(');
    expect(read('lib/bottom-sheet-motion.ts')).toMatch(/export function sheetPull\([\s\S]*sheetDragRelease\(g\.dy, g\.vy\) === 'close'/);
    expect(shell).toContain("dragToDismiss === 'handle'");
  });
  it('runs the pull by the one shared rule, which claims the touch at its start (inside a Modal a later claim is never asked)', () => {
    expect(shell).toMatch(/const pulls = useMemo\(\s*\(\) =>[\s\S]{0,400}?sheetPulls\(\{/);
    expect(shell).toContain('PanResponder.create(pulls.sheet)');
    expect(shell).not.toContain('onMoveShouldSetPanResponder');
  });
  // Phone, 28 Dec 2026: with the sheet holding the touch, its rows did not scroll (Fabric iOS stops a scroll view
  // while a view around it is the JS responder). The rows' own pull sits INSIDE the scroll view.
  it('gives scrolling rows their own pull, on a view inside the scroll view, only in a whole-sheet pull', () => {
    expect(shell).toMatch(/export function SheetScrollView\(/);
    expect(shell).toMatch(/<RowsPull\.Provider value=\{dragToDismiss === true \? pulls\.rows : null\}>/);
    expect(shell).toContain('rowsPull(() => top.current)');
    expect(shell).toContain('PanResponder.create(rows)');
    // The touch is the rows' from its start, also when the scroll view takes it to stop a glide.
    expect(shell).toMatch(/onTouchStart=\{\(e\) => \{\s*rows\.onRowsTouchStart\(\);/);
    // The pull's view is the scroll view's only child: around the rows, inside the scroll view.
    expect(shell).toMatch(/<ScrollView\s+\{\.\.\.rest\}\s+bounces=\{false\}[\s\S]*?\}\}\s*>\s*<View style=\{contentContainerStyle\} \{\.\.\.pan\.panHandlers\}>/);
    expect(shell).toContain('top.current = sheetRowsAtTop(e.nativeEvent.contentOffset.y)');
    // No rubber band at the top: a pull down there moves the sheet, not the rows.
    expect(shell).toMatch(/<ScrollView\s+\{\.\.\.rest\}\s+bounces=\{false\}/);
  });
  it('keeps a whole-sheet pull sheet inside the screen, so its rows scroll instead of running off the top', () => {
    expect(shell).toContain("dragToDismiss === true ? styles.fit : null");
    expect(shell).toMatch(/fit: \{ flexShrink: 1 \}/);
  });
  it('gives the strip nothing to cover but the grab bar: every strip-only sheet starts its content under it', () => {
    // The strip is the top 24 pt of the sheet and takes every touch there.
    expect(shell).toMatch(/handleZone: \{ position: 'absolute', top: 0, left: 0, right: 0, height: 24 \}/);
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
  it('every whole-sheet pull scrolls its rows by the shared rule (scroll while there is more, close at the top)', () => {
    for (const f of WHOLE_SHEET_PULLS) {
      const s = read(f);
      expect(s, f).toMatch(/<BottomSheet[^>]*\bdragToDismiss\b(?!=)/);
      expect(s, f).toContain('<SheetScrollView');
      // A plain vertical ScrollView there would not scroll under the whole-sheet pull (Fabric iOS).
      expect(s.match(/<ScrollView(?![^>]*horizontal)/g), f).toBeNull();
    }
  });
  // A new whole-sheet pull with a plain ScrollView would freeze its rows: it has to be named above.
  it('knows every whole-sheet pull in the app', () => {
    const found = (readdirSync(SRC, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && /<BottomSheet\b[^\n]*\bdragToDismiss\b(?!=)|^\s+dragToDismiss$/m.test(read(f)))
      .filter((f) => f !== 'components/ui/bottom-sheet.tsx')
      .sort();
    expect(found).toEqual([...WHOLE_SHEET_PULLS].sort());
  });
  it('the page-sheet Finish sheet stays a page sheet', () => {
    expect(read('components/log/log-sheets.tsx')).toContain('presentationStyle="pageSheet"');
  });
});

describe('nothing opens a new screen while a sheet is still closing', () => {
  it('the sticker sheet opens Share only once it has gone', () => {
    const s = read('components/stickers/sticker-sheet.tsx');
    expect(s).toContain('onDismiss={runPending}');
    expect(s).toMatch(/pending\.current = \(\) => router\.push\(/);
  });
  it('the group chat reasons sheet stays mounted, and Report opens it from the press-and-hold menu, which is no sheet', () => {
    const s = read('app/(app)/messages/group/[groupId].tsx');
    expect(s).not.toContain('{sheet ? <ChoiceSheet');
    // Since chat actions PR 9 the first step (Report, Block) is the menu inside the list, not a sheet: there is no
    // sheet still closing when the reasons open, and no second step inside one sheet.
    expect(s).toContain("<ChoiceSheet title={sheet ? 'Why are you reporting this?' : null} choices={sheet ? choices(sheet) : []} onClose={() => setSheet(null)} />");
    expect(s).toMatch(/report: \(\) => \{\s+actions\.close\(\);\s+setSheet\(\{ messageId: m\.id \}\);\s+\}/);
    expect(read('components/messages/hold-menu.tsx')).not.toMatch(/<Modal|<BottomSheet|app-modal|bottom-sheet/);
    expect(read('components/messages/hold-list.tsx')).not.toMatch(/<Modal|<BottomSheet|app-modal|bottom-sheet/);
  });
  it('the group members Mute menu stays mounted, so the chosen mute runs (iOS runs it on dismiss)', () => {
    const s = read('app/(app)/messages/members/[groupId].tsx');
    expect(s).not.toMatch(/\{muting \? \(\s*<ChoiceSheet/);
    expect(s).toContain("title={muting ? 'Mute notifications' : null}");
  });
});

describe('existing testIDs stay (Maestro flows)', () => {
  const ids: Record<string, string[]> = {
    'components/ui/menu-sheet.tsx': ['menu-grab-bar', 'menu-popover', 'cancelTestID'],
    'components/community/profile-card-sheet.tsx': ['profile-card-sheet', 'profile-card-scrim', 'profile-card-close'],
    'components/stickers/sticker-sheet.tsx': ['sticker-sheet', 'sheet-close'],
    'components/food/when-picker.tsx': ['when-sheet', 'when-close', 'when-done'],
    'components/food/log-when-sheet.tsx': ['when-sheet', 'when-backdrop', 'when-done'],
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

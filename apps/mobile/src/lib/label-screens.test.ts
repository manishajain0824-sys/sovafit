// Label photo screens (drawing-v2 in the owner's notes, MJ 24 Dec 2026): the Not found card, "Photograph the label",
// its result cards and the filled Create a food form. The rules and the words are tested in label-flow.test.ts and
// custom-food-fields.test.tsx; this file pins how the screens are wired, read as text.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const scan = read('app/(app)/food/scan.tsx');
const label = read('app/(app)/food/label.tsx');
const custom = read('app/(app)/food/custom.tsx');
const layout = read('app/(app)/_layout.tsx');
const ui = read('components/food/label-ui.tsx');
const photo = read('lib/label-photo.ts');
const flow = read('lib/label-flow.ts');
const store = read('lib/label-draft-store.ts');
const native = read('lib/label-reader-native.ts');

describe('Not found (after a barcode scan)', () => {
  it('offers "Photograph the label" first, only where the label photo switch is on (label-photo-flag.ts)', () => {
    expect(scan).toContain('body = labelPhoto ? (');
    const withReader = scan.slice(scan.indexOf('labelPhoto ? ('), scan.indexOf(') : ('));
    expect(withReader.indexOf('title="Photograph the label"')).toBeGreaterThan(0);
    expect(withReader.indexOf('title="Photograph the label"')).toBeLessThan(withReader.indexOf('title="Create a food" variant="secondary"'));
    expect(withReader.indexOf('title="Create a food" variant="secondary"')).toBeLessThan(withReader.indexOf('title="Scan again" variant="secondary"'));
    expect(withReader).toContain('<Card variant="hero" style={styles.panel} testID="scan-not-found">');
    expect(scan.split('title="Photograph the label"').length).toBe(2);
  });

  it("with the switch off (every other client, Android, a build without the reader) the card is today's: Create a food is the main button", () => {
    const without = scan.slice(scan.indexOf(') : ('), scan.indexOf("phase.kind === 'invalid'"));
    expect(without).toContain('<Button title="Create a food" testID="scan-create" onPress={create} />');
    expect(without).not.toContain('Photograph');
    expect(without).not.toContain('variant="hero"');
  });

  it('Android has no reader yet, so it never shows the button', () => {
    expect(native).toContain("Platform.OS === 'ios' ? requireOptionalNativeModule<LabelReaderNative>('LabelReader') : null");
    expect(native).toContain('available: native !== null');
  });

  it('opens the label camera with the scanned barcode and the day', () => {
    expect(scan).toContain("router.replace({ pathname: '/food/label', params: { barcode: phase.code, ...(params.day ? { day: params.day } : {}) } })");
    expect(layout).toContain('<Stack.Screen name="food/label" options={{ presentation: \'modal\' }} />');
  });
});

describe('Photograph the label', () => {
  it('shows the drawn words', () => {
    for (const words of [
      'Photograph the label',
      "{'Fit the whole table in the frame.\\nKeep the pack flat and avoid glare.'}",
      "Flash {torch ? 'on' : 'off'}",
      'We couldn&apos;t read this label',
      'Try again in good light, with the whole table in the frame. You can also type the numbers in.',
      'Some numbers weren&apos;t clear',
      'Part of the label is missing',
      // "We found two columns but couldn't read their headings. …": the drawn sentence, word for word in label-flow.test.ts.
      '{columnNote(phase.left.columns)}',
      'title="Left column"',
      'title="Right column"',
      'title="Neither one"',
      'title="Use this column"',
      'title="Take again"',
      'title="Use what we read"',
      'title="Type it in"',
      'title="Add another photo"',
    ])
      expect(label, words).toContain(words);
    expect(ui).toContain('Reading the label…');
    // Not drawn on this screen.
    expect(label).not.toContain('Search by name');
  });

  it('the buttons of each card are in the drawn order and weight', () => {
    const card = (id: string) => label.slice(label.indexOf(`testID="${id}"`), label.indexOf('</Card>', label.indexOf(`testID="${id}"`)));
    // Couldn't read: Take again (main), Type it in (outline).
    expect(card('label-unreadable')).toMatch(/\{takeAgain\}\s*<Button title="Type it in" variant="secondary"/);
    // Not clear: Take again (main), Use what we read (outline).
    expect(card('label-unclear')).toMatch(/\{takeAgain\}\s*\{useIt\}/);
    // Missing: Add another photo (main), Use what we read (outline), Take again (link).
    expect(card('label-missing')).toMatch(/<Button title="Add another photo" testID="label-another" onPress=\{\(\) => another\(draft\)\} \/> : null\}\s*\{useIt\}\s*<TextButton title="Take again"/);
    expect(label).toContain('const takeAgain = <Button title="Take again" testID="label-again" onPress={again} />;');
    expect(label).toContain('<Button title="Use what we read" variant="secondary" testID="label-use" onPress={() => openForm(draft)} />');
  });

  it('"Use this column" waits for a pick; "Neither one" goes to typing it in', () => {
    expect(label).toContain('<Button title="Use this column" testID="label-column-use" disabled={phase.pick === null} onPress={() => pickColumn(phase)} />');
    expect(label).toMatch(/if \(p\.pick === 'neither'\) typeItIn\(\);\s*else settle\(merged\(p\.pick === 0 \? p\.left : p\.right\)\);/);
    expect(label).toContain('{columnNote(phase.left.columns)}');
    expect(label).not.toContain('We found two columns');
    expect(label).toContain("readLabel(read, { column: 0 })");
    expect(label).toContain("readLabel(read, { column: 1 })");
    expect(label).toContain('{columnQuestion(phase.left.unit)}');
  });

  it('the photo button is muted while reading, and one photo is read at a time', () => {
    expect(label).toContain('<PhotoButton onPress={() => void shoot()} busy={reading} />');
    expect(label).toMatch(/const shoot = async \(\) => \{\s*if \(busy\.current \|\| !camera\.current\) return;\s*busy\.current = true;/);
    expect(ui).toContain('disabled={busy}');
  });

  it('opens Create a food filled in, or empty for "Type it in": always with the barcode, never saving by itself', () => {
    expect(label).toMatch(/const openForm = \(draft: LabelDraft\) => \{\s*setLabelDraft\(draft\);\s*if \(fromForm\) router\.back\(\);\s*else router\.replace\(\{ pathname: '\/food\/custom', params: \{ \.\.\.formParams, label: '1' \} \}\);/);
    // After a first photo that was read ("Add another photo"), "Type it in" and "Neither one" keep that photo's numbers.
    expect(label).toContain("if (kept.current) openForm(kept.current);");
    expect(label).toContain("else if (fromForm) router.back();");
    expect(label).toContain("else router.replace({ pathname: '/food/custom', params: formParams });");
    expect(label).toContain('const formParams = { ...(barcode ? { barcode } : {}), ...(params.day ? { day: params.day } : {}) };');
    expect(label).not.toMatch(/saveCustomFood|customFoodPayload/);
  });

  it('any failure to take or read the photo is the "couldn\'t read" card, never a crash or a silent stop', () => {
    expect(label).toMatch(/\} catch \{[^}]*setPhase\(\{ kind: 'problem', problem: \{ kind: 'unreadable' \}, draft: null \}\);\s*\} finally \{\s*busy\.current = false;/);
  });

  it('sends the person back to the scanner when the camera is not allowed or the label photo switch is off for them', () => {
    expect(label).toContain('const allowed = !!permission?.granted && labelPhoto;');
    expect(label).toMatch(/if \(!back\) return;\s*if \(fromForm\) router\.back\(\);\s*else router\.replace\(\{ pathname: '\/food\/scan'/);
  });
});

describe('"Photograph the label" on Create a food (drawing-v2 2e)', () => {
  it('sits on top of a new, typed-in food only, where the switch is on', () => {
    expect(custom).toContain('{labelPhoto && !editId && !marks ? <LabelPhotoCard onPress={() => void photograph()} scheme={scheme} /> : null}');
    expect(custom.indexOf('<LabelPhotoCard')).toBeLessThan(custom.indexOf('{basics}\n'));
    expect(ui).toContain('Photograph the label');
    expect(ui).toContain('Fills in the numbers. The photo stays on your phone.');
  });

  it('asks for the camera first, then opens the label camera over the form with the barcode and the day', () => {
    // The order (ask, then open; once only) is tested in open-label-camera.test.ts.
    const go = custom.slice(custom.indexOf('const photograph = () =>'), custom.indexOf('async function save'));
    expect(go).toContain('openLabelCamera(photoAsked, {');
    expect(go).toContain('ask: requestCamera,');
    expect(go).toContain("router.push({ pathname: '/food/label', params: { from: 'form', ...(barcode ? { barcode } : {}), ...(params.day ? { day: params.day } : {}) } })");
    expect(go).toContain('Linking.openSettings()');
  });

  it('coming back with a reading fills the numbers and keeps the typed name and brand', () => {
    expect(label).toContain("const fromForm = params.from === 'form';");
    expect(custom).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*if \(!photoAsked\.current\) return;\s*photoAsked\.current = false;\s*const draft = takeLabelDraft\(\);/);
    expect(custom).toContain('setForm((p) => ({ ...filled.form, name: p.name, brand: p.brand }));');
  });
});

describe('the photo and its text stay on the phone', () => {
  const all = [label, ui, photo, flow, store, native];

  it('nothing is logged, uploaded or stored', () => {
    for (const src of all) {
      expect(src).not.toMatch(/console\.|logEvent|captureException|captureMessage/);
      expect(src).not.toMatch(/supabase|fetch\(|uploadAsync|AsyncStorage|SecureStore|MMKV/);
    }
  });

  it("the camera's temporary copy is deleted right after reading, also when reading fails", () => {
    expect(photo).toMatch(/try \{\s*return await deps\.read\(uri, labelLanguages\(region\)\);\s*\} finally \{\s*try \{\s*deps\.drop\(uri\);/);
    expect(label).toContain('const read = await readLabelPhoto(photo.uri, deviceRegion());');
    // The only reader call on the screen goes through readLabelPhoto.
    expect(label).not.toContain('labelReader.read');
  });

  it("the photo's text is kept only while \"Which column?\" is open, and the numbers are handed over once, in memory", () => {
    expect(label.split('passes.current = null').length).toBeGreaterThanOrEqual(4);
    expect(label.split('passes.current = read').length).toBe(2);
    expect(store).toMatch(/export const takeLabelDraft = \(\): LabelDraft \| null => \{\s*const d = draft;\s*draft = null;\s*return d;/);
  });

  it('there is no photo-library picker in version 1', () => {
    for (const src of all) expect(src).not.toMatch(/expo-image-picker|launchImageLibrary|MediaLibrary/);
  });
});

describe('Create a food, filled from the photo', () => {
  it('takes the reading once, only for a new food opened from the label camera', () => {
    expect(custom).toContain("const fromLabel = !editId && params.label === '1';");
    expect(custom).toMatch(/if \(!fromLabel\) return;[^}]*const draft = takeLabelDraft\(\);\s*if \(!draft\) return;\s*const filled = formFromDraft\(draft\);\s*setForm\(filled\.form\);\s*setMarks\(filled\.marks\);/);
    expect(custom.split('takeLabelDraft()').length).toBe(3);
  });

  it('never saves by itself: Save food is the only way to save', () => {
    expect(custom.split('void save()').length).toBe(2);
    expect(custom).toContain("onPress={() => void save()} disabled={busy || loading || !!loadError} testID=\"custom-save\"");
  });

  it('shows the note on top and the one main card only then', () => {
    expect(custom).toContain('{marks ? <LabelNote body={labelNote(marks)} scheme={scheme} /> : null}');
    expect(custom.indexOf('<LabelNote')).toBeLessThan(custom.indexOf('{basics}\n'));
    expect(custom).toMatch(/\{marks \? \(\s*<LabelNumbersCard form=\{form\} errors=\{fieldErrors\} marks=\{marks\} [^\n]*\/>\s*\) : \(\s*<PerAmountCard /);
    expect(custom).toContain('marks={marks ?? undefined} withoutMain={marks !== null}');
    expect(ui).toContain('Read from your photo. Check it against the pack.');
  });

  it('typing in a box takes its "Check" away', () => {
    expect(custom).toContain('setMarks((m) => (m ? marksAfterChange(m, key) : m));');
  });

  it('still has no barcode box, and Close asks before the reading is lost', () => {
    expect(custom).not.toContain('custom-barcode');
    // `start` is never set from the photo, so the filled form counts as changed.
    expect(custom).not.toMatch(/setStart\(filled/);
  });
});

describe('review fixes (24 Dec): the flash and a photo left behind', () => {
  it('the flash stays on for the photo and goes off right after, also when no photo came back', () => {
    const shoot = label.slice(label.indexOf('const shoot = async'), label.indexOf('const again = '));
    expect(shoot.split('setTorch(false)').length).toBe(2);
    expect(shoot).toMatch(/takePictureAsync\(\{ quality: 1, shutterSound: false \}\)\.finally\(\(\) => \{\s*if \(alive\.current\) setTorch\(false\);\s*\}\);/);
    expect(shoot.indexOf('setTorch(false)')).toBeGreaterThan(shoot.indexOf('takePictureAsync'));
  });

  it('only the label screen takes photos with this camera, so its cache folder never holds a photo waiting to upload', () => {
    const files = (dir: string): string[] =>
      readdirSync(join(__dirname, '..', dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    const takers = files('.').filter((f) => /takePictureAsync|recordAsync|takePicture\(/.test(read(f)));
    expect(takers).toEqual([join('app', '(app)', 'food', 'label.tsx')]);
    // Queued photos are copied into the documents folder (outbox-files.ts), never left in the cache.
    expect(read('lib/outbox-files.ts')).toContain("new Directory(Paths.document, 'message-outbox')");
  });

  it('the app clears that folder when it starts', () => {
    const root = read('app/_layout.tsx');
    expect(root).toContain("import { clearLabelPhotos } from '@/lib/outbox-files';");
    expect(root).toMatch(/useEffect\(\(\) => \{\s*clearLabelPhotos\(\);\s*\}, \[\]\);/);
  });
});

describe('largest text (26 Dec): the camera always fits, the cards scroll', () => {
  const camera = label.slice(label.lastIndexOf('const reading = phase.kind'), label.indexOf('return (\n    <SafeAreaView'));
  const cards = label.slice(label.indexOf("phase.kind === 'problem'"), label.lastIndexOf('const reading = phase.kind'));

  it("uses the app's 1.4 cap, as the tab labels and the day strip", () => {
    expect(ui).toContain('export const LABEL_CAMERA_MAX_SCALE = 1.4;');
  });

  it('caps the title, the hint, the flash pill and "Reading the label…", so the frame and the photo button stay on screen', () => {
    const head = label.slice(label.indexOf('<View style={styles.head}>'), label.indexOf('<CloseButton testID="label-close"'));
    expect(head).toContain('maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}');
    expect(camera.split('maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}').length).toBe(3);
    expect(camera).toMatch(/styles\.hint\]} maxFontSizeMultiplier=\{LABEL_CAMERA_MAX_SCALE\}/);
    // The pill never grows past its third of the row: one line, shrunk a little when it has to.
    expect(camera).toMatch(/numberOfLines=\{1\} adjustsFontSizeToFit minimumFontScale=\{0\.8\} maxFontSizeMultiplier=\{LABEL_CAMERA_MAX_SCALE\}>\s*Flash \{torch \? 'on' : 'off'\}/);
    const finder = ui.slice(ui.indexOf('export function LabelViewfinder'), ui.indexOf('export function PhotoButton'));
    expect(finder).toMatch(/viewfinderStyles\.onCamera\]} maxFontSizeMultiplier=\{LABEL_CAMERA_MAX_SCALE\}>Reading the label…/);
  });

  it('VoiceOver still reads everything: no label or role was taken away', () => {
    expect(label).toContain('accessibilityLabel="Flash"');
    expect(ui).toContain('accessibilityLabel="Take the photo"');
    expect(ui).toContain('accessibilityLabel="Camera view. Fit the whole nutrition table in the frame."');
    expect(label).not.toContain('allowFontScaling={false}');
    expect(ui).not.toContain('allowFontScaling={false}');
  });

  it('the result cards keep the full text size and scroll instead, so no button is out of reach', () => {
    expect(cards).not.toContain('maxFontSizeMultiplier');
    expect(label).toMatch(/const scrolls = allowed && \(phase\.kind === 'problem' \|\| phase\.kind === 'column'\);/);
    expect(label).toMatch(/\{scrolls \? \(\s*<ScrollView style=\{styles\.scroll\} contentContainerStyle=\{styles\.scrollBody\} alwaysBounceVertical=\{false\} testID="label-cards">\s*\{body\}\s*<\/ScrollView>\s*\) : \(\s*body\s*\)\}/);
  });

  it("the scroll area reaches the screen's edges, so the card's shadow is not cut at normal size", () => {
    expect(label).toContain('scroll: { flex: 1, margin: -16 },');
    expect(label).toContain('scrollBody: { padding: 16 },');
    expect(label).toContain('column: { padding: 16, gap: 16 },');
  });
});

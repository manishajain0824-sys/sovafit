// The Android label reader (modules/label-reader/android, Google ML Kit on the phone). Kotlin does not run here, so this
// holds the things that must stay true of the source: registered for Android, the same calls as the iPhone reader, the
// models bundled in the app (nothing downloaded, no Play services model), files only, nothing logged, and no way to
// reach it from the app yet (the JS side asks for the module on iOS only, see label-reader-native.test.ts).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../modules/label-reader');
const kotlin = join(root, 'android/src/main/java/expo/modules/labelreader');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const sources = () => (existsSync(kotlin) ? readdirSync(kotlin).map((f) => readFileSync(join(kotlin, f), 'utf8')) : []);

describe('label reader, Android', () => {
  it('is registered for Android next to the iPhone module', () => {
    const config = JSON.parse(read('expo-module.config.json')) as { platforms: string[]; android?: { modules: string[] }; apple: { modules: string[] } };
    expect(config.platforms).toEqual(['apple', 'android']);
    expect(config.android?.modules).toEqual(['expo.modules.labelreader.LabelReaderModule']);
    expect(config.apple.modules).toEqual(['LabelReaderModule']);
  });

  it('has the same name and calls as the iPhone module', () => {
    const module = sources().join('\n');
    expect(module).toContain('Name("LabelReader")');
    expect(module).toContain('Function("languages")');
    expect(module).toContain('AsyncFunction("read")');
  });

  it('ships its ML Kit models in the app: nothing is downloaded', () => {
    const gradle = read('android/build.gradle');
    expect(gradle).toContain('com.google.mlkit:text-recognition:');
    expect(gradle).toContain('com.google.mlkit:text-recognition-devanagari:');
    expect(gradle).not.toContain('play-services-mlkit');
  });

  it('never logs and only opens a file', () => {
    const module = sources().join('\n');
    expect(sources().length).toBeGreaterThan(0);
    expect(module).not.toMatch(/\bLog\.|println|printStackTrace|Timber/);
    expect(module).toContain('"file"');
  });

  it('is in git, though folders named android are ignored', () => {
    const file = join(root, 'android/build.gradle');
    const ignored = () => {
      try {
        execFileSync('git', ['check-ignore', '-q', '--no-index', file], { cwd: root });
        return true;
      } catch {
        return false;
      }
    };
    expect(ignored()).toBe(false);
  });
});

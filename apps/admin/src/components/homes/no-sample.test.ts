import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const files = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.tsx'));

/** Plan Cut 1: no Home may ship made-up numbers, labelled or not. SampleBadge stays for the gallery only. */
describe('role Homes', () => {
  it('has Home files to check', () => expect(files.length).toBeGreaterThan(0));
  it.each(files)('%s imports and renders no sample data', (file) => {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    expect(src).not.toMatch(/SampleBadge|SAMPLE_/);
  });
});

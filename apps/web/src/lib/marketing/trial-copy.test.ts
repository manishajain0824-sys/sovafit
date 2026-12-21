import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRIAL_DAYS } from '@caltracker/shared';
import { TRIAL_LENGTH, ctaLabel } from './trial-copy';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('trial wording', () => {
  it('is derived from TRIAL_DAYS', () => expect(TRIAL_LENGTH).toBe(`${TRIAL_DAYS} days`));
  it('no marketing page hard-codes a different trial length', () => {
    for (const f of ['app/marketing/page.tsx', 'app/marketing/pricing/page.tsx', 'app/marketing/features/page.tsx', 'app/marketing/signup/page.tsx']) {
      expect(read(f), f).not.toMatch(/1 month/);
    }
  });
  it('the Terms and Refund pages say the same number of days', () => {
    expect(read('app/marketing/terms/page.tsx')).toContain(`${TRIAL_DAYS} days`);
    expect(read('app/marketing/refund/page.tsx')).toContain(`${TRIAL_DAYS}-day`);
  });
});

describe('ctaLabel', () => {
  it('says Request access until billing is on, then Start free trial', () => {
    expect(ctaLabel(false)).toBe('Request access');
    expect(ctaLabel(true)).toBe('Start free trial');
  });
});

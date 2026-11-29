import { describe, expect, it } from 'vitest';
import { visitorHash, visitorSalt } from './quota';

describe('visitor hashes', () => {
  it('needs a salt of 16+ characters', () => {
    expect(visitorSalt({})).toBeNull();
    expect(visitorSalt({ SITE_FORM_IP_SALT: 'short' })).toBeNull();
    expect(visitorSalt({ SITE_FORM_IP_SALT: 'a-long-enough-salt-value' })).toBe('a-long-enough-salt-value');
  });

  it('is a keyed hash: stable for one salt, different for another, never the address', async () => {
    const a = await visitorHash('203.0.113.7', 'salt-one-0123456789');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await visitorHash(' 203.0.113.7 ', 'salt-one-0123456789')).toBe(a);
    expect(await visitorHash('203.0.113.7', 'salt-two-0123456789')).not.toBe(a);
    expect(a).not.toContain('203');
    expect(await visitorHash(null, 'salt-one-0123456789')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { visitorBucket, visitorHash, visitorSalt } from './quota';

describe('visitor buckets', () => {
  it('IPv4 stays as is', () => {
    expect(visitorBucket(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(visitorBucket('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });
  it('IPv6 counts by its /64 (one home or phone network), whatever the spelling', () => {
    expect(visitorBucket('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(visitorBucket('2001:DB8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(visitorBucket('2001:0db8:0001:0002:0:0:0:9')).toBe('2001:db8:1:2::/64');
    expect(visitorBucket('2001:db8::5')).toBe('2001:db8:0:0::/64');
    expect(visitorBucket('[2001:db8:1:2::1]')).toBe('2001:db8:1:2::/64');
  });
  it('anything else is used as typed (lower case)', () => {
    expect(visitorBucket('Not-An-IP')).toBe('not-an-ip');
  });
});

describe('visitor hashes bucket IPv6', () => {
  it('two addresses in one /64 are one visitor', async () => {
    expect(await visitorHash('2001:db8:1:2::1', 'salt-one-0123456789')).toBe(await visitorHash('2001:db8:1:2:ffff::9', 'salt-one-0123456789'));
    expect(await visitorHash('2001:db8:1:2::1', 'salt-one-0123456789')).not.toBe(await visitorHash('2001:db8:1:3::1', 'salt-one-0123456789'));
  });
});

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

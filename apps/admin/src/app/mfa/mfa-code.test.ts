import { describe, expect, it } from 'vitest';
import { codeToSend, withoutCodeParam } from './mfa-code';

describe('codeToSend', () => {
  it('sends what the field shows when state missed it (typed before React took over)', () => {
    expect(codeToSend('557059', '')).toBe('557059');
    expect(codeToSend(' 557 059 ', '')).toBe('557059');
  });
  it('falls back to state, and nothing is nothing', () => {
    expect(codeToSend('', '123456')).toBe('123456');
    expect(codeToSend(null, '')).toBe('');
  });
});

describe('withoutCodeParam', () => {
  it('drops a leaked code and keeps the rest', () => {
    expect(withoutCodeParam('https://admin.sovafit.app/mfa?code=557059')).toBe('/mfa');
    expect(withoutCodeParam('https://admin.sovafit.app/mfa?ended=1&code=1')).toBe('/mfa?ended=1');
  });
  it('leaves an address without a code alone', () => {
    expect(withoutCodeParam('https://admin.sovafit.app/mfa?ended=1')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { codeToSend, withoutCodeParam } from './verify-code';

describe('codeToSend', () => {
  it('sends what the field shows when state missed it (typed before React took over)', () => {
    expect(codeToSend('code', '557059', '')).toBe('557059');
  });

  it('keeps only digits of the 6-digit field', () => {
    expect(codeToSend('code', ' 557 059 ', '')).toBe('557059');
  });

  it('the field wins over a stale state', () => {
    expect(codeToSend('code', '123456', '12')).toBe('123456');
  });

  it('falls back to state when the field is empty or missing', () => {
    expect(codeToSend('code', '', '654321')).toBe('654321');
    expect(codeToSend('code', null, '654321')).toBe('654321');
  });

  it('a recovery code keeps its letters and dash', () => {
    expect(codeToSend('recovery', ' k7f2-9xqm ', '')).toBe('k7f2-9xqm');
  });

  it('nothing typed anywhere is nothing to send', () => {
    expect(codeToSend('code', '', '')).toBe('');
  });
});

describe('withoutCodeParam', () => {
  it('drops a leaked code and keeps the rest of the address', () => {
    expect(withoutCodeParam('https://coach.sovafit.app/security/verify?code=557059')).toBe('/security/verify');
    expect(withoutCodeParam('https://coach.sovafit.app/security/verify?next=%2Fclients&code=557059&mode=recovery#x')).toBe(
      '/security/verify?next=%2Fclients&mode=recovery#x',
    );
  });

  it('leaves an address without a code alone', () => {
    expect(withoutCodeParam('https://coach.sovafit.app/security/verify?next=%2Fclients')).toBeNull();
  });
});

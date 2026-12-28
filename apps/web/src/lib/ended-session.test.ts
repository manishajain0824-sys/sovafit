import { expect, it, vi } from 'vitest';
import { ENDED_SESSION_COOKIE, endedSession, rememberEndedSession } from './ended-session';

const ME = '11111111-1111-4111-8111-111111111111';

it('says whose session ended and whether they chose it, for one minute, out of reach of scripts', () => {
  for (const chosen of [true, false]) {
    const set = vi.fn<(name: string, value: string, options: object) => void>();
    rememberEndedSession({ set }, 'coach.sovafit.app', { userId: ME, chosen });
    const [name, value, options] = set.mock.calls[0]!;
    expect(name).toBe(ENDED_SESSION_COOKIE);
    expect(options).toMatchObject({ httpOnly: true, secure: true, maxAge: 60 });
    expect(endedSession(value)).toEqual({ userId: ME, chosen });
  }
});

it('anything else is nobody', () => {
  for (const v of [undefined, '', 'x', `${ME}.`, `${ME}.all`, `${ME}.chosen.x`, `:${ME}`]) expect(endedSession(v)).toBeNull();
});

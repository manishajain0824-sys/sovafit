import { describe, expect, it } from 'vitest';
import { problemWith } from './check-worker-cookies.mjs';

const base = 'http://127.0.0.1:8799';

describe('check-worker-cookies problemWith', () => {
  it('fails a redirect to another host (run 46379780193: everything 301ed to the coach site)', () => {
    expect(problemWith(base, '/', 301, 'https://coach.sovafit.app/')).toMatch(/another host/);
    expect(problemWith(base, '/home', 308, 'https://coach.sovafit.app/home')).toMatch(/another host/);
  });

  it('keeps same-host redirects ok, relative or absolute', () => {
    expect(problemWith(base, '/', 307, '/sign-in')).toBeNull();
    expect(problemWith(base, '/home', 307, 'http://127.0.0.1:8799/sign-in?next=%2Fhome')).toBeNull();
  });

  it('requires /sign-in to answer 200', () => {
    expect(problemWith(base, '/sign-in', 200, null)).toBeNull();
    expect(problemWith(base, '/sign-in', 307, '/home')).toMatch(/not 200/);
    expect(problemWith(base, '/sign-in', 404, null)).toMatch(/not 200/);
  });

  it('fails a server error', () => {
    expect(problemWith(base, '/home', 500, null)).toMatch(/server error/);
  });
});

import { describe, expect, it } from 'vitest';
import { resetLinks, resetTokenFrom } from './reset-page';

const T = 'b'.repeat(64);

describe('resetTokenFrom', () => {
  it('accepts a token-shaped value only', () => {
    expect(resetTokenFrom(T)).toBe(T);
    expect(resetTokenFrom(undefined)).toBeNull();
    expect(resetTokenFrom(['a', 'b'])).toBeNull();
    expect(resetTokenFrom('"><script>')).toBeNull();
    expect(resetTokenFrom('short')).toBeNull();
  });
});

describe('resetLinks', () => {
  it('builds the app link on the apex, the scheme fallback and the website path', () => {
    const l = resetLinks(T);
    expect(l.universal).toBe(`https://sovafit.app/app/reset?token_hash=${T}`);
    expect(l.fallback).toBe(`caltracker://app/reset?token_hash=${T}`);
    expect(l.web).toBe(`/auth/confirm?token_hash=${T}&type=recovery&next=/set-password`);
  });
});

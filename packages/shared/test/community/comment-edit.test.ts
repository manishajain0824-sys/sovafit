import { describe, expect, it } from 'vitest';
import { COMMENT_BODY_MAX, canEditComment, checkCommentEdit, commentTimeLabel } from '../../src';

describe('canEditComment', () => {
  it('is only the author, never the coach', () => {
    expect(canEditComment({ userId: 'a', isCoach: false }, 'a')).toBe(true);
    expect(canEditComment({ userId: 'b', isCoach: false }, 'a')).toBe(false);
    expect(canEditComment({ userId: 'c', isCoach: true }, 'a')).toBe(false);
  });
});

describe('checkCommentEdit', () => {
  it('trims and accepts changed words', () => {
    expect(checkCommentEdit('Old', '  New  ', COMMENT_BODY_MAX)).toEqual({ status: 'ok', body: 'New' });
  });
  it('refuses empty and blank', () => {
    expect(checkCommentEdit('Old', '', COMMENT_BODY_MAX).status).toBe('empty');
    expect(checkCommentEdit('Old', '  \n ', COMMENT_BODY_MAX).status).toBe('empty');
  });
  it('says unchanged when only spacing differs', () => {
    expect(checkCommentEdit('Old', 'Old', COMMENT_BODY_MAX).status).toBe('unchanged');
    expect(checkCommentEdit('Old', ' Old ', COMMENT_BODY_MAX).status).toBe('unchanged');
  });
  it('allows exactly the limit and refuses one more', () => {
    expect(checkCommentEdit('Old', 'x'.repeat(COMMENT_BODY_MAX), COMMENT_BODY_MAX).status).toBe('ok');
    expect(checkCommentEdit('Old', 'x'.repeat(COMMENT_BODY_MAX + 1), COMMENT_BODY_MAX).status).toBe('too_long');
  });
});

describe('commentTimeLabel', () => {
  it('adds "· edited" only for an edited comment', () => {
    expect(commentTimeLabel('2m', null)).toBe('2m');
    expect(commentTimeLabel('2m', undefined)).toBe('2m');
    expect(commentTimeLabel('2m', '2026-12-04T10:00:00Z')).toBe('2m · edited');
  });
});

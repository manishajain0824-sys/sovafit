import { beforeEach, describe, expect, it, vi } from 'vitest';

const reportServerError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/server', () => ({ reportServerError }));

const { fail, failFor } = await import('./action-result');

beforeEach(() => {
  reportServerError.mockReset();
});

describe('fail', () => {
  it('returns only ok:false and the code', () => {
    expect(fail('assign_save_failed', 'action:assign.assignProgram')).toEqual({ ok: false, code: 'assign_save_failed' });
  });

  it('reports a server failure once, with only the code and where', () => {
    fail('assign_save_failed', 'action:assign.assignProgram');
    expect(reportServerError.mock.calls).toEqual([[{ code: 'assign_save_failed', where: 'action:assign.assignProgram' }]]);
    reportServerError.mockReset();
    fail('server_error', 'action:clients.removeClient');
    expect(reportServerError.mock.calls).toEqual([[{ code: 'server_error', where: 'action:clients.removeClient' }]]);
  });

  it('never reports a refusal of bad input', () => {
    fail('field_required', 'action:overview.addNote');
    fail('request_invalid', 'action:overview.addNote');
    fail('meal_photo_invalid', 'action:meals.saveCoachMeal');
    expect(reportServerError).not.toHaveBeenCalled();
  });

  it('still answers when the reporter throws', () => {
    reportServerError.mockImplementation(() => {
      throw new Error('down');
    });
    expect(fail('assign_save_failed', 'action:assign.assignProgram')).toEqual({ ok: false, code: 'assign_save_failed' });
  });
});

describe('failFor', () => {
  it('turns the database rate limit into rate_limited, and is not reported as a server failure', () => {
    expect(failFor({ code: 'PT429', message: 'too many requests' }, 'message_send_failed', 'action:messages.sendMessage')).toEqual({ ok: false, code: 'rate_limited' });
    expect(reportServerError).not.toHaveBeenCalled();
  });
  it('keeps the given code for any other error', () => {
    expect(failFor({ code: '23503', message: 'fk' }, 'comment_save_failed', 'action:community.addComment')).toEqual({ ok: false, code: 'comment_save_failed' });
  });
  it('turns the billing refusals into their own codes, not "going a bit fast" (billing step 4)', () => {
    expect(failFor({ code: 'PT429', message: 'client_paused' }, 'assign_save_failed', 'action:assign.assignProgram')).toEqual({ ok: false, code: 'client_paused' });
    expect(failFor({ code: 'PT429', message: 'client_limit' }, 'server_error', 'action:x')).toEqual({ ok: false, code: 'client_limit' });
    expect(failFor({ code: 'PT429', message: 'active_choice_wait' }, 'server_error', 'action:x')).toEqual({ ok: false, code: 'active_choice_wait' });
    expect(reportServerError).not.toHaveBeenCalled();
  });
});

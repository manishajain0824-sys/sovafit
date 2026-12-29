import { describe, expect, it, vi } from 'vitest';

// The real screen path: Yes runs the existing deleteMyAccount (mocked here), No never does.
const deleteMyAccount = vi.fn<(client: unknown) => Promise<{ status: 'deleted' }>>(() => Promise.resolve({ status: 'deleted' }));
vi.mock('./delete-account', () => ({ deleteMyAccount }));
const { answerDeleteConfirm, DELETE_CONFIRM_COPY, YES_WAIT_MS } = await import('./delete-confirm');
const { deleteMyAccount: del } = await import('./delete-account');

// The question has been open for a while.
const LATER = 5000;
const client = { functions: { invoke: vi.fn() } };
const setup = () => {
  deleteMyAccount.mockClear();
  const running = { current: false };
  const close = vi.fn();
  // Stands in for the screen's confirm(): it awaits the existing delete call exactly as the screen does.
  const confirm = vi.fn(async () => {
    await del(client);
  });
  return { running, close, confirm };
};
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Delete account: "Are you sure?"', () => {
  it('No closes the dialog and never calls delete', async () => {
    const { running, close, confirm } = setup();
    answerDeleteConfirm('no', running, close, confirm, LATER);
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteMyAccount).not.toHaveBeenCalled();
    expect(running.current).toBe(false);
  });

  it('Yes closes the dialog and calls delete exactly once', async () => {
    const { running, close, confirm } = setup();
    answerDeleteConfirm('yes', running, close, confirm, LATER);
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
    expect(deleteMyAccount).toHaveBeenCalledWith(client);
    expect(running.current).toBe(false);
  });

  it('a double tap on Yes still deletes only once', async () => {
    const { running, close, confirm } = setup();
    answerDeleteConfirm('yes', running, close, confirm, LATER);
    answerDeleteConfirm('yes', running, close, confirm, LATER);
    await flush();
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
  });

  it('Yes in the first half second does nothing: no delete, and the question stays open', async () => {
    const { running, close, confirm } = setup();
    for (const ms of [0, 120, YES_WAIT_MS - 1, Number.NaN]) answerDeleteConfirm('yes', running, close, confirm, ms);
    await flush();
    expect(YES_WAIT_MS).toBe(500);
    expect(close).not.toHaveBeenCalled();
    expect(deleteMyAccount).not.toHaveBeenCalled();
    answerDeleteConfirm('yes', running, close, confirm, YES_WAIT_MS);
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
  });

  it('No works at once', () => {
    const { running, close, confirm } = setup();
    answerDeleteConfirm('no', running, close, confirm, 0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('No after No, then Yes: one delete, and only on Yes', async () => {
    const { running, close, confirm } = setup();
    answerDeleteConfirm('no', running, close, confirm, LATER);
    answerDeleteConfirm('no', running, close, confirm, LATER);
    expect(deleteMyAccount).not.toHaveBeenCalled();
    answerDeleteConfirm('yes', running, close, confirm, LATER);
    await flush();
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
  });

  it('a failed run frees Yes again (the screen shows the error; the client may retry)', async () => {
    const { running, close } = setup();
    const failing = vi.fn(async () => {
      await del(client);
      throw new Error('x');
    });
    answerDeleteConfirm('yes', running, close, () => failing().catch(() => {}), LATER);
    await flush();
    expect(running.current).toBe(false);
  });

  it('uses the Luis wording', () => {
    expect(DELETE_CONFIRM_COPY).toEqual({ title: 'Are you sure?', body: 'This cannot be undone.', no: 'No', yes: 'Yes, delete my account' });
  });
});

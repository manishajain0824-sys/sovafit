import { clientResetRedirect } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { sendClientResetEmail } from './client-reset';

describe('sendClientResetEmail', () => {
  it("sends the app's reset link (the same one the app's Forgot password sends), not the coach site's", async () => {
    const resetPasswordForEmail = vi.fn().mockResolvedValue({ data: {}, error: null });
    await sendClientResetEmail({ resetPasswordForEmail }, 'client@example.com');
    expect(resetPasswordForEmail).toHaveBeenCalledWith('client@example.com', { redirectTo: clientResetRedirect() });
    // recovery.html only switches to the app link on this exact value.
    expect(resetPasswordForEmail).toHaveBeenCalledWith('client@example.com', { redirectTo: 'https://sovafit.app/app/reset' });
  });
  it("passes Supabase's answer through", async () => {
    const error = new Error('rate limited');
    const resetPasswordForEmail = vi.fn().mockResolvedValue({ data: null, error });
    expect((await sendClientResetEmail({ resetPasswordForEmail }, 'c@example.com')).error).toBe(error);
  });
});

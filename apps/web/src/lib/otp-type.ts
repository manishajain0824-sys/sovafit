import type { EmailOtpType } from '@supabase/supabase-js';

// The only email links the site sends (supabase/templates/invite.html, recovery.html). Others (magiclink, email,
// signup, email_change) are refused: anyone can mint such a link for their OWN account, and one click on it would sign
// a victim's browser into the attacker's account (login CSRF). The set-up's email code is checked in a server action
// (verifyOtp with the code), not through this page.
//
// A browser "state" cookie can't bind these links to the browser that asked: invites are opened on a new device, and a
// reset link is often opened on the phone. A recovery link still signs in only to /set-password and the two-step pages.
const OTP_TYPES: readonly EmailOtpType[] = ['invite', 'recovery'];

export function isOtpType(value: string | null | undefined): value is EmailOtpType {
  return OTP_TYPES.some((t) => t === value);
}

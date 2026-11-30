// Throwaway email services refused at coach sign-up (spec §15: "disposable domains blocked"), so one person can't
// collect trial after trial. Not exhaustive: well-known services only. Subdomains count too (x.mailinator.com).
// Add a domain here when support sees one being used; the sign-up server action is the only caller.

const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set([
  '10minutemail.com', '10minutemail.net', '20minutemail.com', '33mail.com', 'anonaddy.me', 'burnermail.io',
  'byom.de', 'deadaddress.com', 'discard.email', 'discardmail.com', 'dispostable.com', 'dropmail.me',
  'emailondeck.com', 'emailfake.com', 'fakeinbox.com', 'fakemail.net', 'getairmail.com', 'getnada.com',
  'grr.la', 'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'harakirimail.com', 'inboxbear.com', 'inboxkitten.com',
  'incognitomail.org', 'jetable.org', 'mail-temp.com', 'mail.tm', 'mailcatch.com', 'maildrop.cc', 'mailinator.com',
  'mailinator.net', 'mailinator2.com', 'mailnesia.com', 'mailnull.com', 'mailpoof.com', 'mailsac.com',
  'mintemail.com', 'moakt.com', 'mohmal.com', 'mytemp.email', 'mytrashmail.com', 'nada.email', 'nowmymail.com',
  'one-time.email', 'sharklasers.com', 'spam4.me', 'spamavert.com', 'spambox.us', 'spamgourmet.com', 'spamex.com',
  'spaml.com', 'tempail.com', 'tempinbox.com', 'tempm.com', 'tempmail.com', 'tempmail.net', 'tempmail.plus',
  'tempmailo.com', 'tempr.email', 'temp-mail.io', 'temp-mail.org', 'throwawaymail.com', 'trash-mail.com',
  'trashmail.com', 'trashmail.de', 'trashmail.net', 'trashmail.ws', 'wegwerfmail.de', 'yopmail.com', 'yopmail.fr',
  'yopmail.net', 'zetmail.com',
]);

/** True when the address's domain (or a parent domain) is a known throwaway email service. */
export function isDisposableEmail(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 0) return false;
  const parts = email.slice(at + 1).trim().toLowerCase().replace(/\.$/, '').split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}

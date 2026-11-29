/**
 * The Sovafit header every email starts with: the owl lockup as a PNG hosted on our own site (email clients block or
 * break SVG and data: images), in a table-based, inline-styled layout on a white background so it looks the same in
 * Gmail, Outlook and Apple Mail.
 *
 * Used by the Edge Function emails (send-invite, admin-coach, delete-account) and, copied verbatim, by the Supabase
 * Auth templates in supabase/templates/*.html (a test checks they match). The PNG is made by scripts/generate-logo.ts.
 */

/**
 * The site that hosts the email images. The coach site (moved from https://staging.sovafit.app, which keeps
 * serving /email/ for emails already sent). The one value to change if the coach site moves again: then update the three supabase/templates/*.html (their test names the line), re-paste them
 * in the Supabase dashboard (docs/runbooks/environments.md) and redeploy the Edge Functions.
 */
export const EMAIL_SITE_URL = 'https://coach.sovafit.app';

/**
 * Served from apps/web/public, outside the sign-in check (apps/web/src/proxy.ts). Only URL-safe characters: the live
 * site redirects an '@' to '%40'. The old copy, public/email/sovafit-logo@2x.png, stays until the hosted Supabase
 * templates are re-pasted and the emails already sent with it no longer matter.
 */
export const EMAIL_LOGO_PATH = '/email/sovafit-logo-2x.png';
export const EMAIL_LOGO_URL = `${EMAIL_SITE_URL}${EMAIL_LOGO_PATH}`;

/** Display size in the email (CSS px); the PNG is twice this for sharp screens. Width : height of the full lockup. */
export const EMAIL_LOGO_WIDTH = 276;
export const EMAIL_LOGO_HEIGHT = 80;

/** Inlined because email clients ignore stylesheets (Obsidian on white, packages/design-tokens). */
const BG = '#FFFFFF';
const TEXT = '#171717';

/** Everything before the email's own content: the outer white table, the logo row and the start of the content cell. */
export const EMAIL_LAYOUT_START = `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${BG}" style="width:100%;background-color:${BG};border-collapse:collapse;">
<tr>
<td align="center" style="padding:0 16px;">
<table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse;">
<tr>
<td align="left" style="padding:24px 0 8px;">
<img src="${EMAIL_LOGO_URL}" width="${EMAIL_LOGO_WIDTH}" height="${EMAIL_LOGO_HEIGHT}" alt="Sovafit" style="display:block;width:${EMAIL_LOGO_WIDTH}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;">
</td>
</tr>
<tr>
<td align="left" style="padding:8px 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:${TEXT};">
`;

/** Closes what EMAIL_LAYOUT_START opened. */
export const EMAIL_LAYOUT_END = `
</td>
</tr>
</table>
</td>
</tr>
</table>
`;

/** Puts an email's own HTML under the Sovafit logo, in the shared layout. */
export function emailLayout(content: string): string {
  return `${EMAIL_LAYOUT_START}${content}${EMAIL_LAYOUT_END}`;
}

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

/**
 * The header logo: the dark-theme lockup (copper owl, ivory wordmark) as a transparent PNG, shown on an Obsidian band so
 * it reads the same in Light and Dark mail apps (a dark band is left alone by a client's dark mode). Display size in CSS
 * px; the PNG is twice this. Made by scripts/generate-logo.ts.
 */
export const EMAIL_HEADER_LOGO_PATH = '/email/sovafit-email-logo.png';
export const EMAIL_HEADER_LOGO_URL = `${EMAIL_SITE_URL}${EMAIL_HEADER_LOGO_PATH}`;
export const EMAIL_HEADER_LOGO_WIDTH = 150;
export const EMAIL_HEADER_LOGO_HEIGHT = 43;

/** Inlined because email clients ignore stylesheets (packages/design-tokens: Obsidian, Ivory, deep copper). */
const BG = '#FFFFFF';
const TEXT = '#171717';
export const EMAIL_PAGE_BG = '#F3EEE8';
export const EMAIL_BAND_BG = '#171717';
export const EMAIL_BUTTON_BG = '#8E5030';

/** A bulletproof button (a table cell, so Outlook draws it too): deep copper with white text, 4.5 : 1 or better. */
export function emailButton(href: string, label: string): string {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:8px 0 24px;"><tr><td align="center" class="sf-btn" bgcolor="${EMAIL_BUTTON_BG}" style="background-color:${EMAIL_BUTTON_BG};border-radius:10px;"><a href="${href}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:10px;">${label}</a></td></tr></table>`;
}

/** Everything before the email's own content: the page, the Obsidian logo band and the start of the white card. */
export const EMAIL_LAYOUT_START = `<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>@media (prefers-color-scheme: dark){.sf-page{background-color:#0E0E0E !important}.sf-card{background-color:#1F1B18 !important;color:#F3E9DE !important}.sf-card h2,.sf-card p{color:#F3E9DE !important}.sf-code{background-color:#2B2622 !important}.sf-btn{background-color:#B8734F !important}.sf-btn a{color:#171717 !important}}</style>
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" class="sf-page" bgcolor="${EMAIL_PAGE_BG}" style="width:100%;background-color:${EMAIL_PAGE_BG};border-collapse:collapse;">
<tr>
<td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;border-collapse:separate;border-radius:16px;overflow:hidden;">
<tr>
<td align="center" bgcolor="${EMAIL_BAND_BG}" style="background-color:${EMAIL_BAND_BG};padding:28px 24px;">
<img src="${EMAIL_HEADER_LOGO_URL}" width="${EMAIL_HEADER_LOGO_WIDTH}" height="${EMAIL_HEADER_LOGO_HEIGHT}" alt="Sovafit" style="display:block;width:${EMAIL_HEADER_LOGO_WIDTH}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;">
</td>
</tr>
<tr>
<td align="left" class="sf-card" bgcolor="${BG}" style="background-color:${BG};padding:32px 32px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:${TEXT};">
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

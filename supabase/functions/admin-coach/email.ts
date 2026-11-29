// "Your coach has closed their Sovafit workspace": sent to each client after their coach's workspace is deleted
// (mockup ClientEmail.dc.html). Same plain style as the other emails (send-invite/email.ts); no button.

import { emailLayout } from '@caltracker/shared';

export interface WorkspaceClosedEmailParams {
  clientFirstName: string;
  /** Captured before the delete: the coach's profile is gone by the time this is sent. */
  coachName: string;
}

const escapeHtml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export function renderWorkspaceClosedEmail(p: WorkspaceClosedEmailParams): {
  subject: string;
  html: string;
  text: string;
} {
  const coach = p.coachName.trim() || 'Your coach';
  const greeting = p.clientFirstName.trim() ? `Hi ${p.clientFirstName.trim()},` : 'Hi,';
  const subject = 'Your coach has closed their Sovafit workspace';
  const lines = [
    `${coach} has closed their coaching workspace on Sovafit, so you no longer have access to its workouts, programs, messages and community.`,
    'Your Sovafit account is still here. If you start training with another coach on Sovafit, they can invite you with this email address.',
    'If you’d rather delete your account, open the app and go to Settings → Delete account, or reply to support@sovafit.app.',
  ];
  const text = ['Sovafit', '', greeting, '', ...lines.flatMap((l) => [l, '']), '— Sovafit'].join('\n');
  const html = emailLayout(`<p><strong>Sovafit</strong></p>
<p>${escapeHtml(greeting)}</p>
${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n')}
<p>— Sovafit</p>`);
  return { subject, html, text };
}

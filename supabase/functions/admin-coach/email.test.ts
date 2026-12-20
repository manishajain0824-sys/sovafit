import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { EMAIL_LAYOUT_END, EMAIL_LAYOUT_START, EMAIL_HEADER_LOGO_URL, EMAIL_HEADER_LOGO_WIDTH, EMAIL_HEADER_LOGO_HEIGHT } from '@caltracker/shared';
import { renderWorkspaceClosedEmail } from './email.ts';

Deno.test('workspace-closed email: subject, greeting and the three lines from the mockup', () => {
  const m = renderWorkspaceClosedEmail({ clientFirstName: 'Kay', coachName: 'Luca Banks' });
  assertEquals(m.subject, 'Your coach has closed their Sovafit workspace');
  assertStringIncludes(m.text, 'Hi Kay,');
  assertStringIncludes(m.text, 'Luca Banks has closed their coaching workspace on Sovafit');
  assertStringIncludes(m.text, 'they can invite you with this email address');
  assertStringIncludes(m.text, 'Settings → Delete account, or reply to support@sovafit.app');
  assertStringIncludes(m.html, '<p>Hi Kay,</p>');
});

Deno.test('workspace-closed email: escapes names and falls back when they are missing', () => {
  const m = renderWorkspaceClosedEmail({ clientFirstName: ' ', coachName: '<b>Sam</b>' });
  assertStringIncludes(m.html, '&lt;b&gt;Sam&lt;/b&gt; has closed');
  assert(!m.html.includes('<b>Sam'));
  assertStringIncludes(m.text, 'Hi,');
  assertStringIncludes(renderWorkspaceClosedEmail({ clientFirstName: 'K', coachName: '' }).text, 'Your coach has closed');
});

Deno.test('starts with the Sovafit owl logo (absolute https PNG, size, alt) in the shared email layout', () => {
  const { html } = renderWorkspaceClosedEmail({ clientFirstName: 'Kay', coachName: 'Luca Banks' });
  assert(html.startsWith(EMAIL_LAYOUT_START), html);
  assert(html.endsWith(EMAIL_LAYOUT_END), html);
  assertStringIncludes(html, `<img src="${EMAIL_HEADER_LOGO_URL}" width="${EMAIL_HEADER_LOGO_WIDTH}" height="${EMAIL_HEADER_LOGO_HEIGHT}" alt="Sovafit"`);
  assert(EMAIL_HEADER_LOGO_URL.startsWith('https://'));
});

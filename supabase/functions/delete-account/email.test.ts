import { assert, assertEquals, assertStringIncludes } from '@std/assert';
import { EMAIL_LAYOUT_END, EMAIL_LAYOUT_START, EMAIL_HEADER_LOGO_URL, EMAIL_HEADER_LOGO_WIDTH, EMAIL_HEADER_LOGO_HEIGHT } from '@caltracker/shared';
import { renderClientDeletedEmail } from './email.ts';

Deno.test('client deleted email: subject names the client, body says nothing is needed', () => {
  const m = renderClientDeletedEmail({ coachFirstName: 'Luca', clientName: 'Sam Lee' });
  assertEquals(m.subject, 'Sam Lee deleted their Sovafit account');
  assertStringIncludes(m.text, 'Hi Luca,');
  assertStringIncludes(m.text, 'at their request');
  assertStringIncludes(m.text, "There's nothing you need to do.");
  assertStringIncludes(m.html, 'Sam Lee');
});

Deno.test('client deleted email: names are escaped in HTML', () => {
  const m = renderClientDeletedEmail({ coachFirstName: '<b>', clientName: 'Sam & <script>' });
  assert(!m.html.includes('<script>'));
  assertStringIncludes(m.html, 'Sam &amp; &lt;script&gt;');
});

Deno.test('client deleted email: falls back when names are missing', () => {
  const m = renderClientDeletedEmail({ coachFirstName: '', clientName: '' });
  assertEquals(m.subject, 'A client deleted their Sovafit account');
  assertStringIncludes(m.text, 'Hi,');
});

Deno.test('starts with the Sovafit owl logo (absolute https PNG, size, alt) in the shared email layout', () => {
  const { html } = renderClientDeletedEmail({ coachFirstName: 'Luca', clientName: 'Sam Lee' });
  assert(html.startsWith(EMAIL_LAYOUT_START), html);
  assert(html.endsWith(EMAIL_LAYOUT_END), html);
  assertStringIncludes(html, `<img src="${EMAIL_HEADER_LOGO_URL}" width="${EMAIL_HEADER_LOGO_WIDTH}" height="${EMAIL_HEADER_LOGO_HEIGHT}" alt="Sovafit"`);
  assert(EMAIL_HEADER_LOGO_URL.startsWith('https://'));
});

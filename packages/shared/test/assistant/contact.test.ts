import { describe, expect, it } from 'vitest';
import { buildAssistantRequest } from '../../src/index';
import { withoutContacts } from '../../src/assistant/contact';

const EMAIL = '[email removed]';
const PHONE = '[phone removed]';

describe('email addresses never reach the AI', () => {
  it.each([
    ['Write to ann.lee@example.com today', `Write to ${EMAIL} today`],
    ['(a+b_c@mail.example.co.uk)', `(${EMAIL})`],
    ['It is ANN@EXAMPLE.COM.', `It is ${EMAIL}.`],
    ['x@a.io,y@b.org', `${EMAIL},${EMAIL}`],
    ['mailto:zoë@exämple.de', `mailto:${EMAIL}`],
    ['123456@qq.com', EMAIL],
  ])('%s', (text, out) => expect(withoutContacts(text)).toBe(out));

  it('also right after a line break inside a tool result', () => {
    const json = JSON.stringify({ text: 'Hi\nann@example.com\tbob@example.com' });
    expect(JSON.parse(withoutContacts(json))).toEqual({ text: `Hi\n${EMAIL}\t${EMAIL}` });
  });

  it.each(['3x10 @ 60kg', 'Squat 5x5@100kg', 'Squat 5x5@102.5', 'Bench 3x8@70.kg', 'RPE @8.', '@ann', 'a@b', 'rest @ 90 sec'])('leaves %s alone', (text) => expect(withoutContacts(text)).toBe(text));
});

describe('phone numbers never reach the AI', () => {
  it.each([
    '+91 98765 43210', '+919876543210', '9876543210', '98765 43210', '98765-43210', '098765 43210',
    '+1 (555) 123-4567', '(555) 123-4567', '555-123-4567', '555.123.4567', '555 123 4567', '1-800-555-0199', '5551234567',
    '+44 20 7946 0958', '020 7946 0958', '07911 123456', '07911123456', '+44 (0)7911 123456',
    '+33 6 12 34 56 78', '06 12 34 56 78', '06.12.34.56.78', '0049 30 123456', '+65 9123 4567', '+971 50 123 4567',
  ])('%s', (n) => {
    expect(withoutContacts(n)).toBe(PHONE);
    expect(withoutContacts(`Ring me on ${n}, or tomorrow.`)).toBe(`Ring me on ${PHONE}, or tomorrow.`);
    expect(JSON.parse(withoutContacts(JSON.stringify({ text: `new:\n${n}\nthanks` })))).toEqual({ text: `new:\n${PHONE}\nthanks` });
  });

  it('a short or plain number counts when the words say it is a phone', () => {
    expect(withoutContacts('Call me on 612 345 678')).toBe(`Call me on ${PHONE}`);
    expect(withoutContacts('My phone: 555-1234.')).toBe(`My phone: ${PHONE}.`);
    expect(withoutContacts('WhatsApp 9123 4567')).toBe(`WhatsApp ${PHONE}`);
  });

  it.each([
    '3x10', '5 x 5 x 100 kg', '3 x 8-12', '4x8 @ 62.5kg', '12-10-8-6', '8 10 12 12 10 8', '60 62.5 65 67.5 70', '100 100 100 100', '135 185 225 275', '60-70-80-90-100 kg',
    '135 185 225 2250 kg', '100 200 3000', '1800-2200 kcal', '1800 2000 2200 2400', '8000-10000 steps', '10000 12000 steps', '10,000 steps', '1,250,000', '2026-12-31', '2026-12-31 2027-01-04', '31.12.2026', '31/12/2026 01/01/2027',
    '2027-01-04T10:00:00Z', '2027-01-04T10:00:00.123456+00:00', '20270104', '06:30 07:30 08:45', '06.30-07.30', '90 sec', '5 km in 25:30', 'tempo 3-1-1-0', '3-0-1 3-0-1 3-0-1', 'Mobile 3 x 10 each side', 'call it 100 100 100',
    '00000000-0000-4002-8000-000000000001', 'a0000000-0000-4000-8000-000000000001 12345678-1234-4234-8234-123456789012',
  ])('leaves %s alone', (text) => expect(withoutContacts(text)).toBe(text));
});

describe('a tool result', () => {
  it('keeps its ids, dates and calories exactly', () => {
    const result = JSON.stringify({
      client_id: 'a0000000-0000-4000-8000-000000000001', id: '12345678-1234-4234-8234-123456789012', starts_on: '2027-01-04', at: '2027-01-04T10:00:00.123456+00:00',
      kcal: 2200, kcal_exact: 2183.3333333333335, protein_g: 180, range: '1800-2200 kcal', days: [2150, 2200, 1980], steps: 10432,
      text: 'From 04/01/27 - 10/01/27 I ate 2200 2150 1980 kcal. Started 04.01.27 - 10.01.27. Week of 2027-01-04 - 2027-01-10. 3x10 100 kg',
    });
    expect(withoutContacts(result)).toBe(result);
  });
  it('still loses a number dialled in pairs', () => expect(withoutContacts('06.12.34.56.78')).toBe(PHONE));
});

describe('the longest text, made to be slow', () => {
  const N = 200_000;
  it.each([
    ['digits', '1'.repeat(N)], ['digits and spaces', '1 '.repeat(N / 2)], ['spaces after a digit', `1${' '.repeat(N)}x`], ['brackets', '('.repeat(N)], ['pluses', '+'.repeat(N)],
    ['letters with no @', 'a'.repeat(N)], ['@ signs', '@'.repeat(N)], ['a@ a@', 'a@'.repeat(N / 2)], ['one long name', `${'a'.repeat(N)}@`], ['dots after @', `a@${'.a'.repeat(N / 2)}`],
    ['half ids', '00000000-'.repeat(N / 9)], ['half dates', '2026-'.repeat(N / 5)], ['call call', 'call me '.repeat(N / 8)], ['call me 1', 'call me 1 '.repeat(N / 10)], ['zeros', '0 '.repeat(N / 2)], ['threes', '123 '.repeat(N / 4)],
  ])('%s', (_, text) => {
    const from = performance.now();
    withoutContacts(text);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});

describe('what the proxy sends', () => {
  const ID = 'a0000000-0000-4000-8000-000000000001';
  const NOW = new Date('2027-01-05T10:00:00Z');
  it('has no email address or phone number, in the question, older questions or tool results; ids and sets stay', () => {
    const built = buildAssistantRequest(
      {
        today: '2027-01-05',
        messages: [
          { role: 'user', content: 'Ann is ann@example.com' },
          { role: 'assistant', content: [{ type: 'text', text: 'Ok.' }] },
          { role: 'user', content: 'Her number is 98765 43210. Did she do 3x10 at 60 kg?' },
          { role: 'assistant', content: [{ type: 'thinking', thinking: 'hm', signature: 'sig' }, { type: 'tool_use', id: 't1', name: 'get_client_messages', input: { client_id: ID } }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: JSON.stringify({ client_id: ID, messages: [{ at: '2027-01-04T10:00:00Z', text: 'I moved: +1 555 123 4567\nann@new.example' }] }) }] },
        ],
      },
      { now: NOW },
    );
    if (!built.ok) throw new Error(built.code);
    const sent = JSON.stringify(built.body.messages);
    expect(sent).not.toMatch(/example|98765|4567/);
    for (const kept of ['3x10 at 60 kg', ID, '2027-01-04T10:00:00Z', '"signature":"sig"']) expect(sent).toContain(kept);
  });
  it('nor in pasted notes', () => {
    const built = buildAssistantRequest({ today: '2027-01-05', notes: { client_id: ID }, messages: [{ role: 'user', content: '1. Sam 07911 123456 squats 5x5 100kg' }] }, { now: NOW });
    if (!built.ok) throw new Error(built.code);
    expect(built.body.messages).toEqual([{ role: 'user', content: `1. Sam ${PHONE} squats 5x5 100kg` }]);
  });
});

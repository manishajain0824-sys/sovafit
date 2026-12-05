import { describe, expect, it } from 'vitest';
import {
  ErrorRateLimiter,
  buildClientErrorProps,
  clientErrorKey,
  parseStack,
  sanitizeClientErrorProps,
  scrubErrorDetail,
  scrubFrameFile,
  serviceErrorDetail,
} from '../../src/analytics/client-error';
import { beforeSend } from '../../src/analytics/before-send';

const PII = /luca|Luca|example\.com|Patel|secret|token=|dpl=|platform=|[0-9A-F]{8}-[0-9A-F]{4}-/;

/** A V8 (Chrome) stack whose message line carries personal data and looks like a frame. */
function chromeError(): Error {
  const e = new TypeError("Cannot read 'name' of Luca Patel luca@example.com");
  e.stack = [
    "TypeError: Cannot read 'name' of Luca Patel luca@example.com",
    '    at fake (luca@example.com:1:2) <- message line 2',
    '    at ClientRow (https://coach.sovafit.app/_next/static/chunks/app/clients-3f2a.js?dpl=dpl-production-1:1:2345)',
    '    at async loadClients (https://coach.sovafit.app/_next/static/chunks/main.js:10:20)',
    '    at https://coach.sovafit.app/_next/static/chunks/webpack.js#frag:3:4',
  ].join('\n');
  return e;
}

describe('parseStack', () => {
  it('reads V8 frames, innermost last, and never the message', () => {
    const frames = parseStack(chromeError().stack);
    expect(frames.map((f) => [f.function, f.filename, f.lineno, f.colno])).toEqual([
      ['?', 'https://coach.sovafit.app/_next/static/chunks/webpack.js', 3, 4],
      ['loadClients', 'https://coach.sovafit.app/_next/static/chunks/main.js', 10, 20],
      ['ClientRow', 'https://coach.sovafit.app/_next/static/chunks/app/clients-3f2a.js', 1, 2345],
      ['?', '<unknown>', undefined, undefined],
    ]);
    expect(JSON.stringify(frames)).not.toMatch(PII);
  });

  it('reads JavaScriptCore / Safari frames and skips lines without a line number', () => {
    const frames = parseStack('render@https://coach.sovafit.app/_next/a.js:5:6\nglobal code@https://coach.sovafit.app/b.js:1:1\nnot a frame luca@example.com');
    expect(frames.map((f) => [f.function, f.filename])).toEqual([
      ['?', 'https://coach.sovafit.app/b.js'],
      ['render', 'https://coach.sovafit.app/_next/a.js'],
    ]);
  });

  it('reads Hermes frames and keeps only the bundle file name of device paths', () => {
    const frames = parseStack(
      'Error: boom\n    at TodayScreen (address at /private/var/containers/Bundle/Application/0B6A8F7E-3C2D-4E1F-9A8B-7C6D5E4F3A2B/Sovafit.app/main.jsbundle:1:98765)\n    at anonymous (native)',
    );
    expect(frames.map((f) => [f.function, f.filename, f.in_app])).toEqual([
      ['anonymous', '[native code]', false],
      ['TodayScreen', 'main.jsbundle', true],
    ]);
  });

  it('finishes fast on pathological input (no polynomial backtracking)', () => {
    const started = performance.now();
    const inputs = [
      `    at ${'a ('.repeat(20_000)}`,
      `${'@'.repeat(50_000)}:1`,
      `    at x (${':1'.repeat(30_000)})`,
      `    at f (https://x.app/${'/'.repeat(50_000)}a.js:1:2)`,
      Array.from({ length: 5000 }, () => `    at ${' ('.repeat(90)}x:1:2)`).join('\n'),
    ];
    for (const input of inputs) parseStack(input);
    expect(scrubFrameFile(`https://x.app/${'/'.repeat(50_000)}`)).toBe('https://x.app/');
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('skips frame lines over 500 characters', () => {
    expect(parseStack(`    at f (https://x.app/${'a'.repeat(600)}.js:1:2)\n    at g (https://x.app/b.js:1:2)`).map((f) => f.function)).toEqual(['g']);
  });

  it('caps the number of frames and ignores non-strings', () => {
    expect(parseStack(Array.from({ length: 80 }, (_, i) => `    at f${i} (https://x.app/a.js:${i}:1)`).join('\n'))).toHaveLength(30);
    expect(parseStack(undefined)).toEqual([]);
    expect(parseStack({ toString: () => 'luca' })).toEqual([]);
  });
});

describe('scrubFrameFile', () => {
  it('drops query strings, hashes and Metro options', () => {
    expect(scrubFrameFile('https://coach.sovafit.app/a.js?token=secret#x')).toBe('https://coach.sovafit.app/a.js');
    expect(scrubFrameFile('http://localhost:8081/index.bundle//&platform=ios&dev=true')).toBe('http://localhost:8081/index.bundle/');
  });
  it('replaces ids and rejects odd characters', () => {
    expect(scrubFrameFile('https://x.app/clients/0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b/a.js')).toBe('https://x.app/clients/[id]/a.js');
    expect(scrubFrameFile('https://x.app/Luca Patel.js')).toBe('<unknown>');
  });
});

describe('buildClientErrorProps', () => {
  it('sends type, where, scrubbed screen, build tags and the stack: never the message', () => {
    const props = buildClientErrorProps({
      error: chromeError(),
      where: 'page:global',
      screen: '/clients/0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b?q=luca',
      tags: { app_env: 'production', app_version: 'abc123', app_build: 'luca@example.com', ota_channel: undefined },
    });
    expect(props).toMatchObject({
      error_source: 'sovafit',
      code: 'client_error',
      where: 'page:global',
      screen: '/clients/[id]',
      app_env: 'production',
      app_version: 'abc123',
    });
    expect(props!.$exception_list[0]).toMatchObject({ type: 'TypeError', value: 'client_error', mechanism: { handled: false } });
    expect(props).not.toHaveProperty('app_build');
    expect(JSON.stringify(props)).not.toMatch(PII);
  });

  it('marks boundary errors as handled and accepts thrown non-errors without reading them', () => {
    expect(buildClientErrorProps({ error: new Error('x'), where: 'app:boundary' })!.$exception_list[0].mechanism.handled).toBe(true);
    const props = buildClientErrorProps({ error: 'Luca Patel', where: 'app:rejection' });
    expect(props!.$exception_list[0].type).toBe('NonError');
    expect(JSON.stringify(props)).not.toMatch(PII);
  });

  it('sends nothing for no error, an unknown place, or an error thrown only by a browser extension', () => {
    expect(buildClientErrorProps({ error: undefined, where: 'page:global' })).toBeNull();
    expect(buildClientErrorProps({ error: new Error('x'), where: 'nowhere' as never })).toBeNull();
    const ext = new Error('x');
    ext.stack = 'Error: x\n    at f (chrome-extension://abcdef/content.js:1:2)';
    expect(buildClientErrorProps({ error: ext, where: 'page:global' })).toBeNull();
  });

  it('never throws on hostile errors', () => {
    const hostile = new Proxy({}, { get: () => { throw new Error('boom'); } });
    expect(() => buildClientErrorProps({ error: hostile, where: 'page:global' })).not.toThrow();
  });
});

describe('sanitizeClientErrorProps / beforeSend for $exception', () => {
  const built = () => buildClientErrorProps({ error: chromeError(), where: 'page:boundary', screen: '/home' })!;

  it("drops PostHog's own exception events (they carry the message)", () => {
    const sdk = { $exception_list: [{ type: 'TypeError', value: 'Luca Patel' }], $exception_message: 'Luca Patel' };
    expect(sanitizeClientErrorProps(sdk)).toBeNull();
    expect(beforeSend({ event: '$exception', properties: sdk })).toBeNull();
  });

  it('passes ours, rebuilt: message-like values, extra keys and $exception_* fields are removed', () => {
    const props = {
      ...built(),
      extra: 'luca@example.com',
      $exception_message: 'Luca Patel',
      $exception_list: [{ ...built().$exception_list[0], value: 'Luca Patel' }],
      $current_url: 'https://coach.sovafit.app/invite/abc?token=secret',
      token: 'phc_project',
      distinct_id: 'user-1',
    };
    const out = beforeSend({ event: '$exception', properties: props });
    expect(out).not.toBeNull();
    expect(out!.properties).toMatchObject({
      error_source: 'sovafit',
      where: 'page:boundary',
      screen: '/home',
      $current_url: 'https://coach.sovafit.app/invite/[token]',
      token: 'phc_project',
      distinct_id: 'user-1',
      $geoip_disable: true,
    });
    expect(out!.properties).not.toHaveProperty('extra');
    expect(out!.properties).not.toHaveProperty('$exception_message');
    expect(JSON.stringify(out)).not.toMatch(PII);
  });
});

describe('ErrorRateLimiter', () => {
  it('lets the same error through once per window', () => {
    const l = new ErrorRateLimiter({ sameEveryMs: 1000, maxPerWindow: 100, windowMs: 1000 });
    expect(l.allow('a', 0)).toBe(true);
    expect(l.allow('a', 500)).toBe(false);
    expect(l.allow('b', 500)).toBe(true);
    expect(l.allow('a', 1000)).toBe(true);
  });

  it('caps all errors per window', () => {
    const l = new ErrorRateLimiter({ sameEveryMs: 1, maxPerWindow: 3, windowMs: 1000 });
    expect([1, 2, 3, 4].map((i) => l.allow(`k${i}`, 10))).toEqual([true, true, true, false]);
    expect(l.allow('k5', 1011)).toBe(true);
  });

  it('keys by place, type and innermost frame', () => {
    const a = buildClientErrorProps({ error: chromeError(), where: 'page:global' })!;
    const b = buildClientErrorProps({ error: chromeError(), where: 'page:boundary' })!;
    expect(clientErrorKey(a)).not.toBe(clientErrorKey(b));
    expect(clientErrorKey(a)).toBe(clientErrorKey(buildClientErrorProps({ error: chromeError(), where: 'page:global' })!));
  });
});

describe('scrubErrorDetail and area reports', () => {
  it('removes emails, urls, tokens, ids and long numbers, keeps the first line, cuts to 160', () => {
    const msg = `Failed https://x.supabase.co/rest?apikey=abc for a@b.co Bearer abc.def-123 eyJhbGciOi.eyJzdWIiOi.sig 0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b ${'a1'.repeat(20)} 1234567\nsecond line`;
    const out = scrubErrorDetail(msg);
    expect(out).toBe('Failed [url] for [email] bearer [token] [token] [id] [token] [n]');
    expect(scrubErrorDetail('x'.repeat(10) + ' y'.repeat(200)).length).toBe(160);
    expect(scrubErrorDetail(5)).toBe('');
  });

  it('keeps detail and extra only for area reports, never for crashes', () => {
    const area = buildClientErrorProps({ error: new Error('m'), where: 'app:push', detail: 'it broke', extra: { step: 'register', 'Bad Key': 'x' } });
    expect(area?.detail).toBe('it broke');
    expect(area?.extra).toEqual({ step: 'register' });
    const crash = buildClientErrorProps({ error: new Error('m'), where: 'app:fatal', detail: 'Luca said hi' });
    expect(crash?.detail).toBeUndefined();
    const again = sanitizeClientErrorProps({ ...area, detail: 'mail me a@b.co' });
    expect(again?.detail).toBe('mail me [email]');
    expect(sanitizeClientErrorProps({ ...crash, detail: 'smuggled' })?.detail).toBeUndefined();
  });
});

describe('scrubErrorDetail: personal text', () => {
  const cases: [string, RegExp][] = [
    ['invalid input syntax for type uuid: "Luca Rossi"', /Luca|Rossi/],
    ["invalid input syntax for type integer: 'my left knee hurts'", /knee/],
    ['The file \u201CIMG_4821 Luca at gym.HEIC\u201D couldn\u2019t be opened.', /Luca|gym|IMG/],
    ['Failed to read IMG_4821 Luca at gym.HEIC', /Luca|gym|IMG_4821/],
    ['ENOENT /var/mobile/Containers/Data/Application/AAA/Documents/Luca Rossi/photo.jpg', /Luca|Containers/],
    ['no valid \'aps-environment\' entitlement string found for application', /aps-environment/],
    ['Failed to register for remote notifications: no token=abcd1234 sig=xyz', /abcd1234|xyz/],
    ['HKErrorDomain Code=5 Authorization not determined for type HKQuantityTypeIdentifierBodyMass', /HKErrorDomain Code=5\b(?!.*<)/],
    ['Network request failed for https://abc.supabase.co/storage/v1/object/sign/photos/u/p.webp?token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123', /supabase|eyJ|photos/],
    ['upload failed password=hunter2 apikey: sk_live_short', /hunter2|sk_live/],
    ['unterminated "Luca Rossi at the gym', /Luca|gym/],
  ];
  for (const [msg, leak] of cases) {
    it(`scrubs: ${msg.slice(0, 50)}`, () => {
      const out = scrubErrorDetail(msg);
      expect(out).not.toMatch(leak);
      expect(scrubErrorDetail(out)).toBe(out); // idempotent: before-send runs it again
    });
  }

  it('keeps useful words and apostrophes inside words', () => {
    expect(scrubErrorDetail("this install's secret is not registered")).toBe("this install's secret is not registered");
    expect(scrubErrorDetail('invalid input syntax for type uuid: "Luca Rossi"')).toBe('invalid input syntax for type uuid: <q>');
  });
});

describe('serviceErrorDetail', () => {
  it('sends only code, status and a fixed category, never the message', () => {
    const e = { code: '22P02', message: 'invalid input syntax for type uuid: "Luca Rossi"' };
    expect(serviceErrorDetail(e)).toBe('service 22P02 http none invalid');
    expect(serviceErrorDetail(Object.assign(new Error('Luca'), { statusCode: '403' }))).toBe('service nocode http 403 permission');
    expect(serviceErrorDetail({ code: '42501', message: 'x' })).toBe('service 42501 http none permission');
  });
  it('is null for ordinary errors', () => {
    expect(serviceErrorDetail(new Error('boom'))).toBeNull();
    expect(serviceErrorDetail({ code: '', message: 'Network request failed' })).toBeNull();
    expect(serviceErrorDetail('x')).toBeNull();
  });
});

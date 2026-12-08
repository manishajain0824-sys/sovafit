import { describe, expect, it } from 'vitest';
import {
  ErrorRateLimiter,
  buildClientErrorProps,
  ERROR_KINDS,
  classifyError,
  clientErrorKey,
  parseStack,
  sanitizeClientErrorProps,
  scrubFrameFile,
} from '../../src/analytics/client-error';
import { beforeSend } from '../../src/analytics/before-send';
import { sha256Hex } from '../../src/analytics/internal';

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
    const real = [
      ['?', 'https://coach.sovafit.app/_next/static/chunks/webpack.js', 3, 4],
      ['loadClients', 'https://coach.sovafit.app/_next/static/chunks/main.js', 10, 20],
      ['ClientRow', 'https://coach.sovafit.app/_next/static/chunks/app/clients-3f2a.js', 1, 2345],
    ];
    const e = chromeError();
    for (const frames of [parseStack(e.stack), parseStack(e.stack, e.message)]) {
      expect(frames.map((f) => [f.function, f.filename, f.lineno, f.colno])).toEqual(real);
      expect(JSON.stringify(frames)).not.toMatch(PII);
    }
  });

  describe('text that looks like a frame inside the message is never a frame', () => {
    // What a person could type into a workout name, a note or a message that ends up in an error message.
    const fake = 'Could not save Leg day\n    at LucaRossi (diary:1:2)\n    at gym (Luca)\n    at Patel (secret.js:9:9)\nfor Luca';
    const hermes = '    at saveWorkout (address at /private/var/containers/Bundle/Application/0B6A8F7E-3C2D-4E1F-9A8B-7C6D5E4F3A2B/Sovafit.app/main.jsbundle:1:98765)\n    at forEach (native)\n    at anonymous (address at /private/var/x/Sovafit.app/main.jsbundle:1:200)';
    const v8 = '    at saveWorkout (https://coach.sovafit.app/_next/static/chunks/a.js:10:20)\n    at new Promise (<anonymous>)\n    at async run (https://coach.sovafit.app/_next/static/chunks/b.js:3:4)';
    const FAKE = /LucaRossi|diary|gym|Luca|Patel|secret|Leg day/;

    it('a multi-line message gives no frames, with the message known', () => {
      expect(parseStack(`Error: ${fake}\n${hermes}`, fake).map((f) => [f.function, f.filename])).toEqual([
        ['anonymous', 'main.jsbundle'],
        ['saveWorkout', 'main.jsbundle'],
      ]);
      expect(parseStack(`TypeError: ${fake}\n${v8}`, fake).map((f) => f.function)).toEqual(['run', 'saveWorkout']);
    });

    it('a multi-line message gives no frames, without the message (only the closing run of frames is read)', () => {
      expect(parseStack(`Error: ${fake}\n${hermes}`).map((f) => f.function)).toEqual(['anonymous', 'saveWorkout']);
      expect(parseStack(`TypeError: ${fake}\n${v8}`).map((f) => f.function)).toEqual(['run', 'saveWorkout']);
    });

    it('a message that is only fake frames gives no frames when the message is known', () => {
      const only = '\n    at LucaRossi (diary:1:2)\n    at Patel (secret.js:9:9)';
      expect(parseStack(`Error: ${only}\n${v8}`, only).map((f) => f.function)).toEqual(['run', 'saveWorkout']);
      expect(parseStack(`Error: ${only}`, only)).toEqual([]);
    });

    it('a Hermes "... skipping N frames" line is part of the closing run, so the innermost frames are kept', () => {
      const stack = 'Error: x\n    at inner (app:///index.bundle:1:2)\n    ... skipping 12 frames\n    at outer (app:///index.bundle:3:4)';
      expect(parseStack(stack).map((f) => f.function)).toEqual(['outer', 'inner']);
    });

    it('accepted limit: a message whose last line is a valid frame with a line number can still be read as a frame', () => {
      const message = 'Could not save\n    at Luca (diary:1:2)';
      const frames = parseStack(`Error: ${message}\n    at real (app:///index.bundle:5:6)`);
      expect(frames.map((f) => f.function)).toEqual(['real', 'Luca']);
    });

    it('frames without a line number are skipped ("at gym (Luca)", "(native)", "(<anonymous>)")', () => {
      expect(parseStack('Error: x\n    at gym (Luca)\n    at f (native)\n    at new Promise (<anonymous>)')).toEqual([]);
    });

    it('the payload never holds the fake names, and the fingerprint is that of the real top frame', () => {
      const withFake = Object.assign(new Error(fake), { stack: `Error: ${fake}\n${hermes}` });
      const plain = Object.assign(new Error('x'), { stack: `Error: x\n${hermes}` });
      for (const where of ['app:sync', 'app:global'] as const) {
        const props = buildClientErrorProps({ error: withFake, where })!;
        expect(JSON.stringify(sanitizeClientErrorProps(props))).not.toMatch(FAKE);
        expect(props.fingerprint).toBe(buildClientErrorProps({ error: plain, where })!.fingerprint);
        // Unchanged for real stacks: class + innermost in-app frame, exactly as before this parser change.
        expect(props.fingerprint).toBe(sha256Hex('Error|main.jsbundle|saveWorkout').slice(0, 12));
      }
      // A page crash (website) is read the same way.
      const page = buildClientErrorProps({ error: Object.assign(new TypeError(fake), { stack: `TypeError: ${fake}\n${v8}` }), where: 'page:global' })!;
      expect(JSON.stringify(page)).not.toMatch(FAKE);
    });

    it('a message changed after the stack was made falls back to the closing run of frames', () => {
      const e = Object.assign(new Error('other now'), { stack: `Error: ${fake}\n${hermes}` });
      expect(JSON.stringify(buildClientErrorProps({ error: e, where: 'app:sync' }))).not.toMatch(FAKE);
    });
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
    expect(frames.map((f) => [f.function, f.filename, f.in_app])).toEqual([['TodayScreen', 'main.jsbundle', true]]);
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

const LEAKS: [string, RegExp][] = [
  ['DETAIL: Key (name)=(Luca Rossi) already exists.', /Luca|Rossi|\(name\)|already exists/],
  ['Failing row contains (1, Luca Rossi, 80).', /Luca|Rossi|Failing/],
  ['name=Luca Rossi failed', /Luca|Rossi/],
  ['File Luca Rossi photo not found', /Luca|Rossi/],
  ['invalid input syntax for type uuid: "Luca Rossi"', /Luca|Rossi/],
  ["invalid input syntax for type integer: 'my left knee hurts'", /knee/],
  ['The file \u201CIMG_4821 Luca at gym.HEIC\u201D couldn\u2019t be opened.', /Luca|gym|IMG/],
  ['ENOENT /var/mobile/Containers/Data/Application/AAA/Documents/Luca Rossi/photo.jpg', /Luca|Containers/],
  ['Failed to register: token=abcd1234 sig=xyz bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc', /abcd1234|xyz|eyJ/],
  ['Network request failed for https://abc.supabase.co/storage/v1/object/sign/photos/u/p.webp?token=eyJabc.def.ghi', /supabase|eyJ|photos/],
  ['mail luca@example.com 0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b', /luca|example|0b6a8f7e/],
];

describe('area reports carry no message text (allowlist only)', () => {
  const ALLOWED = ['$exception_list', 'error_source', 'code', 'where', 'screen', 'error_kind', 'error_code', 'http_status', 'fingerprint', 'extra', 'app_build', 'app_version', 'ota_update_id', 'ota_channel', 'ota_runtime_version', 'ios_version', 'os', 'os_version'];

  for (const [msg, leak] of LEAKS) {
    it(`nothing of this leaves: ${msg.slice(0, 45)}`, () => {
      const err = Object.assign(new Error(msg), { code: '23505', status: 409 });
      const props = buildClientErrorProps({ error: err, where: 'app:sync', screen: '/today', tags: { app_build: '21' }, extra: { step: 'save', who: 'Luca Rossi' } });
      const sent = JSON.stringify(sanitizeClientErrorProps(props as never));
      expect(sent).not.toMatch(leak);
      expect(sent).not.toMatch(new RegExp(msg.slice(0, 12).replace(/[()=.]/g, '.')));
      expect(Object.keys(props ?? {}).every((k) => ALLOWED.includes(k))).toBe(true);
      expect(Object.keys(sanitizeClientErrorProps(props as never) ?? {}).every((k) => ALLOWED.includes(k))).toBe(true);
      expect(props?.extra).toEqual({ step: 'save' });
    });
  }

  it('an area report has exactly the allowlisted keys', () => {
    const props = buildClientErrorProps({ error: Object.assign(new TypeError('boom'), { code: 'PGRST116', status: 404 }), where: 'app:push', screen: '/x', tags: { app_build: '1', app_version: '1.0', ota_update_id: 'a', ota_channel: 'p', ota_runtime_version: 'r', ios_version: '18', os: 'android', os_version: '35' }, extra: { step: 'a' } });
    expect(Object.keys(props ?? {}).sort()).toEqual([...ALLOWED].sort());
    expect(props?.error_kind).toBe('unknown');
    expect(props?.error_code).toBe('PGRST116');
    expect(props?.http_status).toBe(404);
    expect(props?.fingerprint).toMatch(/^[0-9a-f]{12}$/);
  });

  it('a phone crash fingerprint comes from the error class and top app frame, never the message', () => {
    const crash = (message: string, top: string, Cls: ErrorConstructor = Error) => {
      const e = new Cls(message);
      e.stack = `${Cls.name}: ${message}\n    at ${top} (app:///index.bundle:10:5)\n    at run (app:///index.bundle:20:3)\n    at f (native)`;
      return buildClientErrorProps({ error: e, where: 'app:rejection' })!.fingerprint;
    };
    // A message with a workout name in it (finishOtherFirst): the name must not change or feed the hash.
    const a = crash('Finish or discard Leg day first.', 'loadFeed');
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(crash('Finish or discard Luca Rossi first.', 'loadFeed')).toBe(a);
    expect(crash('x', 'loadPost')).not.toBe(a);
    expect(crash('x', 'loadFeed', TypeError)).not.toBe(a);
    // Line and column numbers are not part of it.
    const moved = new Error('y');
    moved.stack = 'Error: y\n    at loadFeed (app:///index.bundle:99:1)\n    at run (app:///index.bundle:20:3)';
    expect(buildClientErrorProps({ error: moved, where: 'app:global' })!.fingerprint).toBe(a);
  });

  it('an area report fingerprint is the same class + top app frame hash as a crash, never the message', () => {
    const report = (message: string, top: string, where: 'app:sync' | 'app:rejection' = 'app:sync') => {
      const e = new Error(message);
      e.stack = `Error: ${message}\n    at ${top} (app:///index.bundle:10:5)\n    at run (app:///index.bundle:20:3)`;
      return buildClientErrorProps({ error: e, where })!;
    };
    // Two messages that differ only in what a person typed (a workout name, a client name, a note).
    const a = report('Could not save "Leg day" for Luca Rossi', 'saveWorkout');
    const b = report('Could not save "Push A" for Ana Ito', 'saveWorkout');
    expect(a.fingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(b.fingerprint).toBe(a.fingerprint);
    // Even with nothing quoted and no digits to take out, the words themselves never reach the hash.
    expect(report('Luca', 'saveWorkout').fingerprint).toBe(a.fingerprint);
    expect(report('x', 'saveWorkout', 'app:rejection').fingerprint).toBe(a.fingerprint);
    expect(report('x', 'loadFeed').fingerprint).not.toBe(a.fingerprint);
    const sent = JSON.stringify(sanitizeClientErrorProps(a));
    expect(sent).not.toMatch(/Leg day|Luca|Rossi|Could not save/);
  });

  it('an area report with no app frame is fingerprinted by class, area and code, never the message', () => {
    const area = (message: string, where: 'app:sync' | 'app:push', code?: string, Cls: ErrorConstructor = Error) =>
      buildClientErrorProps({ error: Object.assign(new Cls(message), { stack: '' }, code ? { code } : {}), where })!.fingerprint;
    const f = area('Luca Rossi', 'app:sync', '23505');
    expect(f).toMatch(/^[0-9a-f]{12}$/);
    expect(area('Ana Ito wrote something else', 'app:sync', '23505')).toBe(f);
    expect(area('Luca Rossi', 'app:push', '23505')).not.toBe(f);
    expect(area('Luca Rossi', 'app:sync', '42501')).not.toBe(f);
    expect(area('Luca Rossi', 'app:sync')).not.toBe(f);
    expect(area('Luca Rossi', 'app:sync', '23505', TypeError)).not.toBe(f);
    // A stack with no in-app frame (only unknown places) counts as no stack.
    const lib = Object.assign(new Error('Luca'), { code: '23505', stack: 'Error: Luca\n    at f (<unknown>)' });
    expect(buildClientErrorProps({ error: lib, where: 'app:sync' })!.fingerprint).toBe(f);
  });

  it('a phone crash with no stack is fingerprinted by its class alone', () => {
    const e = Object.assign(new RangeError('Luca'), { stack: '' });
    const f = buildClientErrorProps({ error: e, where: 'app:fatal' })!.fingerprint;
    const g = Object.assign(new RangeError('other words'), { stack: '' });
    expect(f).toMatch(/^[0-9a-f]{12}$/);
    expect(buildClientErrorProps({ error: g, where: 'app:fatal' })!.fingerprint).toBe(f);
  });

  it('website crashes carry no kind, code or fingerprint', () => {
    const props = buildClientErrorProps({ error: new Error('Luca Rossi'), where: 'page:rejection' });
    expect(Object.keys(props ?? {}).sort()).toEqual(['$exception_list', 'code', 'error_source', 'where']);
  });

  it('phone crashes carry kind, code, status and fingerprint (never the message, never extra)', () => {
    // An unhandled "Error" on /community (5 Dec) said nothing about what failed: these name it without any text.
    for (const where of ['app:global', 'app:fatal', 'app:rejection', 'app:boundary'] as const) {
      const error = Object.assign(new Error('Luca Rossi could not load'), { code: 'PGRST301', status: 401 });
      const props = buildClientErrorProps({ error, where, extra: { step: 'feed' } });
      expect(props?.error_kind, where).toBe('unknown');
      expect(props?.error_code, where).toBe('PGRST301');
      expect(props?.http_status, where).toBe(401);
      expect(props?.fingerprint, where).toMatch(/^[0-9a-f]{12}$/);
      expect(props?.extra, where).toBeUndefined();
      expect(JSON.stringify(props), where).not.toMatch(/Luca/);
      const out = sanitizeClientErrorProps({ ...props, extra: { step: 'feed' } });
      expect(out?.fingerprint, where).toBe(props?.fingerprint);
      expect(out?.error_code, where).toBe('PGRST301');
      expect(out?.extra, where).toBeUndefined();
    }
  });

  it('the error class is letters only', () => {
    class Weird_Name1 extends Error {}
    expect(buildClientErrorProps({ error: new Weird_Name1('x'), where: 'app:other' })?.$exception_list[0].type).toBe('Error');
  });

  it('smuggled fields are dropped or re-checked on the way out', () => {
    const props = buildClientErrorProps({ error: new Error('x'), where: 'app:push' });
    const out = sanitizeClientErrorProps({ ...props, detail: 'Luca', error_kind: 'Luca Rossi', error_code: 'Luca', http_status: 'x', fingerprint: 'Luca', message: 'Luca' });
    expect(JSON.stringify(out)).not.toMatch(/Luca/);
    expect(out?.error_kind).toBe('unknown');
  });
});

describe('classifyError kinds', () => {
  it('an error whose code or status getter throws is still classified', () => {
    const odd = new Proxy(new Error('Network request failed'), {
      get(t, k): unknown {
        if (k === 'code' || k === 'status') throw new Error('boom');
        return Reflect.get(t, k) as unknown;
      },
    });
    expect(classifyError(odd).kind).toBe('network');
  });

  const kinds: [unknown, string][] = [
    [new Error('no valid "aps-environment" entitlement string found for application'), 'aps_entitlement_missing'],
    [new Error('Authorization not determined for type HKQuantityTypeIdentifierBodyMass'), 'health_not_authorized'],
    [new Error('The operation couldn\u2019t be completed. (com.apple.healthkit error 5.) Authorization denied'), 'health_not_authorized'],
    [new TypeError('Network request failed'), 'network'],
    [new Error('The request timed out'), 'network'],
    [Object.assign(new Error('The object exceeded the maximum allowed size'), { statusCode: '413' }), 'upload_too_large'],
    [{ message: 'x', status: 413 }, 'upload_too_large'],
    [new Error('JWT expired'), 'auth_expired'],
    [new Error('Live Activities are disabled by the user'), 'live_activity_disabled'],
    [new Error('Failed to download update'), 'ota_download_failed'],
    [new Error('permission denied for table x: this token is tied to another device'), 'device_token_conflict'],
    [new Error('something Luca Rossi did'), 'unknown'],
    ['Network request failed', 'network'],
    [undefined, 'unknown'],
  ];
  for (const [err, kind] of kinds) it(`${String((err as { message?: string })?.message ?? err)} -> ${kind}`, () => expect(classifyError(err).kind).toBe(kind));

  it('every kind it returns is in ERROR_KINDS', () => {
    for (const [err] of kinds) expect(ERROR_KINDS).toContain(classifyError(err).kind);
  });

  it('never makes a fingerprint (nothing is hashed from the message)', () => {
    expect(Object.keys(classifyError(Object.assign(new Error('Luca Rossi'), { code: '23505', status: 409 })))).not.toContain('fingerprint');
  });

  it('codes are pattern-checked', () => {
    expect(classifyError({ code: '22P02' }).errorCode).toBe('22P02');
    expect(classifyError({ code: 'Luca Rossi' }).errorCode).toBeUndefined();
    expect(classifyError({ code: 12 }).errorCode).toBe('12');
  });
});

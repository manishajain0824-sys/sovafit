import { scrubUrl } from './scrub-url';

/**
 * Crash and error reports from the coach website and the phone app, as PostHog `$exception` events.
 * Privacy: only fixed, pattern-checked fields leave. The error's message is NEVER sent (it can name a client or quote
 * a message); what is sent is its constructor name, where it was caught, the scrubbed screen, a few build tags, and
 * the stack frames reduced to file (no query string, no device folders), line, column and code function name.
 * `before-send` runs every `$exception` through `sanitizeClientErrorProps` again, and drops any that were not built
 * here (PostHog's own exception autocapture copies the message text).
 */

/** Marks an exception built here; before-send drops every `$exception` without it. */
export const CLIENT_ERROR_SOURCE = 'sovafit';

/** Where the error was caught. `page:*` = coach website, `app:*` = phone app. */
export const CLIENT_ERROR_WHERE = [
  'page:global',
  'page:rejection',
  'page:boundary',
  'app:global',
  'app:fatal',
  'app:rejection',
  'app:boundary',
  // A failure caught on a critical path (apps/mobile/src/lib/error-reporting.ts reportError): the area it happened in.
  'app:push',
  'app:health',
  'app:sync',
  'app:photo',
  'app:auth',
  'app:live-activity',
  'app:ota',
  'app:other',
] as const;
export type ClientErrorWhere = (typeof CLIENT_ERROR_WHERE)[number];

/** Build/runtime tags an error may carry (all short, pattern-checked strings). */
export const CLIENT_ERROR_TAGS = ['app_env', 'app_build', 'app_version', 'ota_update_id', 'ota_channel', 'ota_runtime_version', 'ios_version'] as const;
export type ClientErrorTag = (typeof CLIENT_ERROR_TAGS)[number];

export interface ClientErrorFrame {
  filename: string;
  function: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
  platform: 'web:javascript';
}

export interface ClientException {
  type: string;
  value: string;
  mechanism: { handled: boolean; synthetic: false; type: 'generic' };
  stacktrace?: { type: 'raw'; frames: ClientErrorFrame[] };
}

export interface ClientErrorProps {
  $exception_list: [ClientException];
  error_source: typeof CLIENT_ERROR_SOURCE;
  code: 'client_error';
  where: ClientErrorWhere;
  screen?: string;
  /** A scrubbed, shortened error message (areas only, see scrubErrorDetail). */
  detail?: string;
  /** A few small caller-given facts (e.g. permission: "denied"). */
  extra?: Record<string, string>;
  [tag: string]: unknown;
}

export interface ClientErrorInput {
  error: unknown;
  where: ClientErrorWhere;
  /** Route or screen name; scrubbed here again (ids, tokens, query strings removed). */
  screen?: string | undefined;
  tags?: Partial<Record<ClientErrorTag, string | null | undefined>> | undefined;
  /** The error's message; scrubbed and shortened here. Only sent for `app:<area>` reports, never for crashes. */
  detail?: string | undefined;
  /** Small facts about the failure: up to 5 short keys with short values (scrubbed). Never content. */
  extra?: Record<string, string | number | boolean | null | undefined> | undefined;
}

const TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const FUNCTION_PATTERN = /^[A-Za-z_$][\w$.<>]{0,80}$/;
const FILE_PATTERN = /^[A-Za-z0-9_.:/~+[\]-]{1,200}$/;
const TAG_PATTERN = /^[A-Za-z0-9_.:+-]{1,64}$/;
const SCREEN_PATTERN = /^[A-Za-z0-9_./()[\]+-]{1,100}$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MAX_FRAMES = 30;
const EXTENSION = /^(chrome|moz|safari(-web)?)-extension:/;

const DETAIL_MAX = 160;
const EXTRA_KEY = /^[a-z][a-z0-9_]{0,23}$/;
const EXTRA_MAX = 5;

const FILE_EXT = 'heic|heif|jpe?g|png|webp|gif|mov|mp4|m4a|pdf|txt|csv|json|plist|js|jsx|ts|tsx|swift|bundle|sqlite|db';
/** Opening quote must follow a boundary, so an apostrophe inside a word ("install's") is not a quote. */
const QUOTED = [
  /(^|[\s([:=,])'[^']*'/g,
  /(^|[\s([:=,])"[^"]*"/g,
  /(^|[\s([:=,])`[^`]*`/g,
  /(^|[\s([:=,])[\u2018\u201C][^\u2019\u201D]*[\u2019\u201D]/g,
];
const SECRET_VALUE = /\b(\w*(?:token|secret|key|password|passwd|auth|authorization|code|signature|sig))(\s*[=:]\s*)[^\s,;&)]+/gi;
const FILE_LIKE = new RegExp(`(?:[^\\s:,;()<>]+\\s+){0,6}[^\\s:,;()<>]*\\.(?:${FILE_EXT})\\b`, 'gi');

/**
 * An error message made safe to send: first line only. Every quoted string becomes <q> (database errors quote the
 * offending value), anything path- or file-name-like becomes <path> (up to six words before a file extension, for names
 * with spaces), the value after token/secret/key/password/auth/code/signature is masked, and emails, URLs, JWTs,
 * bearer tokens, UUIDs, long hex strings, long token-like runs and long numbers are replaced; cut to 160 characters.
 * Idempotent (the before-send guard runs it again). Messages from Supabase/PostgREST/storage errors are not sent at
 * all: see serviceErrorDetail. A message can still hold free text nothing can recognise, so only area reports use
 * this, and only for system errors, never for what a person typed.
 */
export function scrubErrorDetail(message: unknown): string {
  if (typeof message !== 'string') return '';
  let out = message.slice(0, 2000).split('\n')[0] ?? '';
  for (const quoted of QUOTED) out = out.replace(quoted, '$1<q>');
  // An unterminated quote swallows the rest.
  out = out.replace(/(^|[\s([:=,])['"`\u2018\u201C].*$/, '$1<q>');
  return out
    .replace(/[A-Za-z][A-Za-z0-9+.-]{1,20}:\/\/[^\s)'"]*/g, '[url]')
    .replace(/eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, '[token]')
    .replace(/bearer\s+[\w.~+/=-]+/gi, 'bearer [token]')
    .replace(SECRET_VALUE, '$1$2<redacted>')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(FILE_LIKE, '<path>')
    .replace(/[^\s]*[\\/][^\s]*/g, (m) => (m === '[url]' ? m : '<path>'))
    .replace(UUID, '[id]')
    .replace(/\b[0-9a-f]{16,}\b/gi, '[token]')
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, '[token]')
    .replace(/\d{6,}/g, '[n]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DETAIL_MAX);
}

/**
 * For errors that come from a service (Supabase/PostgREST/storage: they have a `code` and/or an HTTP status) the
 * message is never sent, it can quote a row value. Only the code, the status and a fixed category leave. Null when the
 * error is not one of those.
 */
export function serviceErrorDetail(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as { code?: unknown; status?: unknown; statusCode?: unknown };
  const code = typeof e.code === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(e.code) ? e.code : '';
  const rawStatus = e.status ?? e.statusCode;
  const status = Number(rawStatus);
  const http = Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
  if (!code && !http) return null;
  let category = 'other';
  if (http === 401 || http === 403 || code === '42501' || code === 'PGRST301') category = 'permission';
  else if (http === 404 || code === 'PGRST116') category = 'not_found';
  else if (http === 409 || code.startsWith('23')) category = 'conflict';
  else if (http === 429) category = 'rate_limit';
  else if (http >= 500) category = 'server';
  else if (code.startsWith('22') || code.startsWith('PGRST1') || http === 400 || http === 422) category = 'invalid';
  return `service ${code || 'nocode'} http ${http || 'none'} ${category}`;
}

function scrubExtra(extra: unknown): Record<string, string> | undefined {
  if (!extra || typeof extra !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(extra as Record<string, unknown>)) {
    if (Object.keys(out).length >= EXTRA_MAX) break;
    if (!EXTRA_KEY.test(k)) continue;
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    out[k] = scrubErrorDetail(String(v)).slice(0, 40);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** `app:push` etc.: reports from a named area (they may carry a scrubbed message); crashes never do. */
function isAreaWhere(where: string): boolean {
  return where.startsWith('app:') && !['app:global', 'app:fatal', 'app:rejection', 'app:boundary'].includes(where);
}

function errorType(error: unknown): string {
  try {
    if (error === null || (typeof error !== 'object' && typeof error !== 'function')) return 'NonError';
    const own: unknown = (error as { name?: unknown }).name;
    if (typeof own === 'string' && TYPE_PATTERN.test(own)) return own;
    const name: unknown = (error as { constructor?: { name?: unknown } }).constructor?.name;
    return typeof name === 'string' && TYPE_PATTERN.test(name) ? name : 'Error';
  } catch {
    return 'Error';
  }
}

/**
 * A stack file name without anything that could identify a person or device: no query string or hash (Next adds
 * `?dpl=`, Metro adds `?platform=`), web URLs keep origin + path (needed to match source maps), local paths keep only
 * the file name (iPhone paths hold the install folder), ids become `[id]`.
 */
export function scrubFrameFile(raw: string): string {
  let file = raw.trim().replace(/^address at /, '');
  const cut = file.search(/[?#&]/);
  if (cut !== -1) file = file.slice(0, cut);
  if (!/^(https?|webpack|app|blob):/.test(file) && !EXTENSION.test(file)) file = file.split('/').pop() ?? '';
  file = file.replace(UUID, '[id]');
  let end = file.length;
  while (end > 1 && file[end - 1] === '/' && file[end - 2] === '/') end--;
  file = file.slice(0, end);
  return FILE_PATTERN.test(file) ? file : '<unknown>';
}

function frame(fn: string | undefined, file: string, line?: string, col?: string): ClientErrorFrame {
  const filename = file === '[native code]' ? file : scrubFrameFile(file);
  const out: ClientErrorFrame = {
    filename,
    function: fn && FUNCTION_PATTERN.test(fn) ? fn : '?',
    in_app: !EXTENSION.test(filename) && filename !== '<unknown>' && filename !== '[native code]',
    platform: 'web:javascript',
  };
  const l = line ? Number(line) : NaN;
  const c = col ? Number(col) : NaN;
  if (Number.isInteger(l) && l >= 0) out.lineno = l;
  if (Number.isInteger(c) && c >= 0) out.colno = c;
  return out;
}

/** Frame lines longer than this are skipped (nothing real is that long; keeps parsing linear and cheap). */
const MAX_LINE = 500;
/** Stacks are read up to this many characters. */
const MAX_STACK = 20_000;
const TRAILING_NUMBER = /:(\d{1,9})$/;

/** `file:line:col` / `file:line` / `file` split from the right (no backtracking regex). */
function splitLocation(loc: string): { file: string; line?: string | undefined; col?: string | undefined } {
  const last = TRAILING_NUMBER.exec(loc);
  if (!last) return { file: loc };
  const rest = loc.slice(0, last.index);
  const prev = TRAILING_NUMBER.exec(rest);
  if (!prev) return { file: rest, line: last[1] };
  return { file: rest.slice(0, prev.index), line: prev[1], col: last[1] };
}

type RawFrame = { fn?: string | undefined; file: string; line?: string | undefined; col?: string | undefined };

/** V8 / Hermes: "at fn (file:1:2)", "at file:1:2", "at fn (address at file:1:2)", "at fn (native)". */
function parseV8Line(line: string): RawFrame | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('at ')) return null;
  const rest = trimmed.slice(3);
  const open = rest.lastIndexOf(' (');
  let fn: string | undefined;
  let loc = rest;
  if (open > 0 && rest.endsWith(')')) {
    fn = rest.slice(0, open);
    loc = rest.slice(open + 2, -1);
  }
  if (fn?.startsWith('async ')) fn = fn.slice(6);
  else if (fn?.startsWith('new ')) fn = fn.slice(4);
  return { fn, ...splitLocation(loc) };
}

/** JavaScriptCore / Firefox: "fn@file:1:2", "@file:1:2", "global code@file:1:2" (must end in a line number). */
function parseAtLine(line: string): RawFrame | null {
  const trimmed = line.trim();
  const at = trimmed.indexOf('@');
  if (at < 0) return null;
  const loc = splitLocation(trimmed.slice(at + 1));
  if (!loc.line) return null;
  return { fn: trimmed.slice(0, at) || undefined, ...loc };
}

/**
 * Stack frames, innermost LAST (PostHog's order). Never reads the message: V8 and Hermes put `Name: message` (maybe
 * several lines) first, so when any line is an `at` frame only `at` lines are read; JavaScriptCore and Firefox leave
 * the message out of the stack, and their `fn@file:line:col` lines must end in a line number.
 */
export function parseStack(stack: unknown): ClientErrorFrame[] {
  if (typeof stack !== 'string') return [];
  const lines = stack.slice(0, MAX_STACK).split('\n').filter((l) => l.length <= MAX_LINE);
  const v8 = lines.some((l) => l.trim().startsWith('at '));
  const frames: ClientErrorFrame[] = [];
  for (const line of lines) {
    const raw = v8 ? parseV8Line(line) : parseAtLine(line);
    if (!raw || !raw.file) continue;
    const file = raw.file === 'native' ? '[native code]' : raw.file;
    frames.push(frame(raw.fn, file, raw.line, raw.col));
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames.reverse();
}

function stackOf(error: unknown): unknown {
  try {
    return error && typeof error === 'object' ? (error as { stack?: unknown }).stack : undefined;
  } catch {
    return undefined;
  }
}

function safeScreen(screen: unknown): string | undefined {
  if (typeof screen !== 'string' || screen === '') return undefined;
  const s = scrubUrl(screen).slice(0, 100);
  return SCREEN_PATTERN.test(s) ? s : undefined;
}

/** True when every frame comes from a browser extension (not our code, not our problem). */
function fromExtension(frames: ClientErrorFrame[]): boolean {
  return frames.length > 0 && frames.every((f) => EXTENSION.test(f.filename) || f.filename === '[native code]');
}

/**
 * The properties of a `$exception` event for an error caught in a browser or the phone app, or null when there is
 * nothing worth sending (no error at all, or an error thrown only by a browser extension).
 */
export function buildClientErrorProps(input: ClientErrorInput): ClientErrorProps | null {
  if (input.error === undefined || input.error === null) return null;
  if (!(CLIENT_ERROR_WHERE as readonly string[]).includes(input.where)) return null;
  const frames = parseStack(stackOf(input.error));
  if (fromExtension(frames)) return null;
  const exception: ClientException = {
    type: errorType(input.error),
    value: 'client_error',
    mechanism: { handled: input.where.endsWith(':boundary'), synthetic: false, type: 'generic' },
  };
  if (frames.length > 0) exception.stacktrace = { type: 'raw', frames };
  const props: ClientErrorProps = {
    $exception_list: [exception],
    error_source: CLIENT_ERROR_SOURCE,
    code: 'client_error',
    where: input.where,
  };
  const screen = safeScreen(input.screen);
  if (screen) props.screen = screen;
  if (isAreaWhere(input.where)) {
    const detail = scrubErrorDetail(input.detail);
    if (detail) props.detail = detail;
    const extra = scrubExtra(input.extra);
    if (extra) props.extra = extra;
  }
  for (const tag of CLIENT_ERROR_TAGS) {
    const v = input.tags?.[tag];
    if (typeof v === 'string' && TAG_PATTERN.test(v)) props[tag] = v;
  }
  return props;
}

function sanitizeFrame(raw: unknown): ClientErrorFrame | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.filename !== 'string') return null;
  const out = frame(
    typeof f.function === 'string' ? f.function : undefined,
    f.filename,
    typeof f.lineno === 'number' ? String(f.lineno) : undefined,
    typeof f.colno === 'number' ? String(f.colno) : undefined,
  );
  return out;
}

/**
 * Re-checks an outgoing `$exception` (before-send): null unless it was built by `buildClientErrorProps`, and only
 * its known fields survive, each re-validated. Any `$` property PostHog's SDK added is handled by the caller.
 */
export function sanitizeClientErrorProps(props: Record<string, unknown>): Record<string, unknown> | null {
  if (props.error_source !== CLIENT_ERROR_SOURCE) return null;
  const where = props.where;
  if (typeof where !== 'string' || !(CLIENT_ERROR_WHERE as readonly string[]).includes(where)) return null;
  const list = props.$exception_list;
  const first: unknown = Array.isArray(list) ? list[0] : undefined;
  if (!first || typeof first !== 'object') return null;
  const e = first as Record<string, unknown>;
  const type = typeof e.type === 'string' && TYPE_PATTERN.test(e.type) ? e.type : 'Error';
  const mechanism = e.mechanism as { handled?: unknown } | undefined;
  const exception: ClientException = {
    type,
    value: 'client_error',
    mechanism: { handled: mechanism?.handled === true, synthetic: false, type: 'generic' },
  };
  const rawFrames = (e.stacktrace as { frames?: unknown } | undefined)?.frames;
  if (Array.isArray(rawFrames)) {
    const frames = rawFrames.slice(0, MAX_FRAMES).map(sanitizeFrame).filter((f): f is ClientErrorFrame => f !== null);
    if (frames.length > 0) exception.stacktrace = { type: 'raw', frames };
  }
  const out: Record<string, unknown> = {
    $exception_list: [exception],
    error_source: CLIENT_ERROR_SOURCE,
    code: 'client_error',
    where,
  };
  const screen = safeScreen(props.screen);
  if (screen) out.screen = screen;
  if (isAreaWhere(where)) {
    const detail = scrubErrorDetail(props.detail);
    if (detail) out.detail = detail;
    const extra = scrubExtra(props.extra);
    if (extra) out.extra = extra;
  }
  for (const tag of CLIENT_ERROR_TAGS) {
    const v = props[tag];
    if (typeof v === 'string' && TAG_PATTERN.test(v)) out[tag] = v;
  }
  return out;
}

/** Same error = same type, same innermost frame and same place caught. */
export function clientErrorKey(props: Pick<ClientErrorProps, '$exception_list' | 'where'> & { detail?: string | undefined }): string {
  const e = props.$exception_list[0];
  const frames = e.stacktrace?.frames ?? [];
  const top = frames[frames.length - 1];
  const place = top ? `${top.filename}:${top.lineno ?? ''}:${top.colno ?? ''}` : '';
  return `${props.where}|${e.type}|${place}${props.detail ? `|${props.detail}` : ''}`;
}

/**
 * Stops one broken screen (an error thrown on every render, or in a loop) from flooding PostHog's free quota:
 * the same error at most once per `sameEveryMs`, and at most `maxPerWindow` errors of any kind per `windowMs`.
 */
export class ErrorRateLimiter {
  private lastSent = new Map<string, number>();
  private recent: number[] = [];

  constructor(
    private readonly opts: { sameEveryMs: number; maxPerWindow: number; windowMs: number } = {
      sameEveryMs: 10 * 60_000,
      maxPerWindow: 10,
      windowMs: 60_000,
    },
  ) {}

  /** True when this error may be sent now (and records it as sent). */
  allow(key: string, now: number): boolean {
    const last = this.lastSent.get(key);
    if (last !== undefined && now - last < this.opts.sameEveryMs) return false;
    this.recent = this.recent.filter((t) => now - t < this.opts.windowMs);
    if (this.recent.length >= this.opts.maxPerWindow) return false;
    this.recent.push(now);
    this.lastSent.set(key, now);
    if (this.lastSent.size > 200) {
      for (const [k, t] of this.lastSent) if (now - t >= this.opts.sameEveryMs) this.lastSent.delete(k);
    }
    return true;
  }
}

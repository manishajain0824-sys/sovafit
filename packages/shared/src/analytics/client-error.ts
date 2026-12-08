import { sha256Hex } from './internal';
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
export const CLIENT_ERROR_TAGS = ['app_env', 'app_build', 'app_version', 'ota_update_id', 'ota_channel', 'ota_runtime_version', 'ios_version', 'os', 'os_version'] as const;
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
  /** Area reports only: a fixed kind from a table of known failures (never message text), see classifyError. */
  error_kind?: ErrorKind;
  /** Area reports only: pattern-checked numeric code / SQLSTATE / PGRST code. */
  error_code?: string;
  http_status?: number;
  /**
   * Phone reports only: first 12 hex of SHA-256 of the error class and top in-app stack frame (file + function), or with
   * no in-app frame the class (crashes) or class + area + code (area reports). Groups equal errors; never reads the
   * message, not even hashed (see errorFingerprint).
   */
  fingerprint?: string;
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
  /** Small facts about the failure: up to 5 short keys with short values (scrubbed). Never content. */
  extra?: Record<string, string | number | boolean | null | undefined> | undefined;
}

const TYPE_PATTERN = /^[A-Za-z]{1,40}$/;
const FUNCTION_PATTERN = /^[A-Za-z_$][\w$.<>]{0,80}$/;
const FILE_PATTERN = /^[A-Za-z0-9_.:/~+[\]-]{1,200}$/;
const TAG_PATTERN = /^[A-Za-z0-9_.:+-]{1,64}$/;
const SCREEN_PATTERN = /^[A-Za-z0-9_./()[\]+-]{1,100}$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MAX_FRAMES = 30;
const EXTENSION = /^(chrome|moz|safari(-web)?)-extension:/;

/** The only extra facts a caller may add (all are fixed words set in our own code, never read from user data). */
const EXTRA_KEYS = new Set(['step', 'metric', 'permission']);
const EXTRA_VALUE = /^[a-z0-9_-]{1,24}$/;
const EXTRA_MAX = 5;

/** The only things an area report says about WHAT failed. Free-text error messages are never sent. */
export const ERROR_KINDS = [
  'aps_entitlement_missing',
  'health_not_authorized',
  'health_unavailable',
  'network',
  'upload_too_large',
  'auth_expired',
  'device_token_conflict',
  'permission_denied',
  'push_token_failed',
  'live_activity_disabled',
  'ota_download_failed',
  'unknown',
] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

/** Known failures, matched against the raw message on the phone only. The first match wins. */
const KIND_TABLE: [RegExp, ErrorKind][] = [
  [/aps-environment/i, 'aps_entitlement_missing'],
  [/network request failed|failed to fetch|fetch failed|network ?error|load failed|timed? ?out|internet connection|network connection was lost|could not connect to the server/i, 'network'],
  [/(authori[sz]ation|not authori[sz]ed).*(denied|not determined|not authori[sz]ed)|HKError.*Code=5|HKErrorAuthorizationDenied/i, 'health_not_authorized'],
  [/health(kit| data)? .*(not available|unavailable)|Apple Health is not available/i, 'health_unavailable'],
  [/payload too large|entity too large|exceeded the maximum allowed size|\b413\b/i, 'upload_too_large'],
  [/jwt expired|token.{0,20}expired|refresh token|session expired/i, 'auth_expired'],
  [/another device/i, 'device_token_conflict'],
  [/live activit.{0,40}(disabled|not enabled|not allowed)|activities.{0,20}(disabled|not enabled)/i, 'live_activity_disabled'],
  [/(update|download).{0,40}(download|update).{0,20}fail|failed to download.{0,20}update|update download/i, 'ota_download_failed'],
  [/remote notifications?|device token|push token|registerForRemoteNotifications/i, 'push_token_failed'],
  [/permission denied|row-level security|not allowed/i, 'permission_denied'],
];

const CODE_PATTERN = /^(\d{1,6}|[0-9A-Z]{5}|PGRST\d{3})$/;

function messageOf(error: unknown): string {
  try {
    if (typeof error === 'string') return error;
    const m: unknown = error && typeof error === 'object' ? (error as { message?: unknown }).message : undefined;
    return typeof m === 'string' ? m : '';
  } catch {
    return '';
  }
}

export interface ErrorClass {
  kind: ErrorKind;
  errorCode?: string;
  httpStatus?: number;
}

/**
 * What an area report says about an error, allowlist only: a fixed kind (from the table of known failures, else
 * 'unknown'), and a pattern-checked code (SQLSTATE, PGRST, numeric) and HTTP status. The message is only matched
 * against the kind table here; it never leaves the phone and is never hashed (see errorFingerprint).
 */
export function classifyError(error: unknown): ErrorClass {
  const message = messageOf(error).slice(0, 2000);
  const out: ErrorClass = { kind: 'unknown' };
  // Reading code/status can throw (a getter, a Proxy, a frozen host object): the report still goes out, just without them.
  try {
    const e = error && typeof error === 'object' ? (error as { code?: unknown; status?: unknown; statusCode?: unknown }) : {};
    const code = e.code;
    if (typeof code === 'string' && CODE_PATTERN.test(code)) out.errorCode = code;
    else if (typeof code === 'number' && Number.isInteger(code) && code >= 0 && code < 1_000_000) out.errorCode = String(code);
    const status = Number(e.status ?? e.statusCode);
    if (Number.isInteger(status) && status >= 100 && status <= 599) out.httpStatus = status;
  } catch {
    delete out.errorCode;
    delete out.httpStatus;
  }
  const hit = KIND_TABLE.find(([re]) => re.test(message));
  if (hit) out.kind = hit[1];
  else if (out.httpStatus === 413) out.kind = 'upload_too_large';
  else if (out.errorCode === '42501') out.kind = 'permission_denied';
  return out;
}

function scrubExtra(extra: unknown): Record<string, string> | undefined {
  if (!extra || typeof extra !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(extra as Record<string, unknown>)) {
    if (Object.keys(out).length >= EXTRA_MAX) break;
    if (!EXTRA_KEYS.has(k)) continue;
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    // Short fixed words only (step names, metric names, permission states): anything else is dropped.
    const value = String(v).toLowerCase().replace(/ /g, '_');
    if (EXTRA_VALUE.test(value)) out[k] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * A phone report's fingerprint: 12 hex of the SHA-256 of its error class and its top in-app stack frame (file and
 * function, no line or column), so equal failures group across builds and messages. With no in-app frame: the class
 * alone for a crash, and class + area + code for an area report. Nothing in it ever comes from the message, not even
 * hashed: a message can hold what a person typed (a workout's or a client's name), and a short one can be guessed back
 * from its hash.
 */
function errorFingerprint(type: string, frames: ClientErrorFrame[], where: string, errorCode: string | undefined): string {
  const top = [...frames].reverse().find((f) => f.in_app);
  if (top) return sha256Hex(`${type}|${top.filename}|${top.function}`).slice(0, 12);
  return sha256Hex(isAreaWhere(where) ? `${type}|${where}|${errorCode ?? ''}` : type).slice(0, 12);
}

/** `app:push` etc.: reports from a named area; only these carry `extra` (small caller-given facts). */
function isAreaWhere(where: string): boolean {
  return where.startsWith('app:') && !['app:global', 'app:fatal', 'app:rejection', 'app:boundary'].includes(where);
}

/**
 * Every phone report (areas and crashes) carries the allowlisted classification: fixed kind, pattern-checked code and
 * HTTP status, and a fingerprint from the error class and stack (never the message, not even hashed). An unhandled "Error" on Community (5 Dec 2026)
 * said nothing about what failed without them. Website crashes stay as they were.
 */
function isClassifiedWhere(where: string): boolean {
  return where.startsWith('app:');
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

/**
 * V8 / Hermes: "at fn (file:1:2)", "at file:1:2", "at fn (address at file:1:2)". Must end in a line number: "at fn
 * (native)", "at x (<anonymous>)" and "at gym (Luca)" are skipped (a frame without one says nothing we can map, and
 * free text written to look like a frame never has one by accident).
 */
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
  const where = splitLocation(loc);
  if (!where.line) return null;
  return { fn, ...where };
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
 * The stack without its leading `Name: message` block, when the message (which can span several lines) is found right
 * after the first line's `Name: ` and ends a line. Otherwise the stack as it is.
 */
function dropMessage(stack: string, message: unknown): string {
  if (typeof message !== 'string' || message === '') return stack;
  const at = stack.indexOf(`: ${message}`);
  const start = at >= 0 && !stack.slice(0, at).includes('\n') ? at + 2 : stack.startsWith(message) ? 0 : -1;
  if (start < 0) return stack;
  const end = start + message.length;
  if (end < stack.length && stack[end] !== '\n') return stack;
  return stack.slice(end);
}

/**
 * Stack frames, innermost LAST (PostHog's order). Never reads the message. V8 and Hermes put `Name: message` (maybe
 * several lines, which may hold text that looks like a frame) first:
 * - when the error's message is known, exactly that `Name: message` block is cut off first;
 * - then only the closing run of `at` lines is read (everything up to the last line that is not an `at` line is
 *   message), and each frame must end in a line number.
 * JavaScriptCore and Firefox leave the message out of the stack, and their `fn@file:line:col` lines must end in a line
 * number.
 */
export function parseStack(stack: unknown, message?: unknown): ClientErrorFrame[] {
  if (typeof stack !== 'string') return [];
  let lines = dropMessage(stack, message).slice(0, MAX_STACK).split('\n');
  const isAt = (l: string) => l.trim().startsWith('at ');
  // Hermes prints "... skipping 12 frames" between frames: part of the closing run, so the frames after it are not
  // mistaken for message text and the innermost ones are kept.
  const isSkip = (l: string) => /^\.\.\. skipping \d{1,6} frames?$/.test(l.trim());
  const v8 = lines.some(isAt);
  if (v8) {
    let last = lines.length - 1;
    while (last >= 0 && (isAt(lines[last]!) || isSkip(lines[last]!) || lines[last]!.trim() === '')) last--;
    lines = lines.slice(last + 1);
  }
  lines = lines.filter((l) => l.length <= MAX_LINE);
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
  const frames = parseStack(stackOf(input.error), messageOf(input.error));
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
  if (isClassifiedWhere(input.where)) {
    const c = classifyError(input.error);
    props.error_kind = c.kind;
    if (c.errorCode) props.error_code = c.errorCode;
    if (c.httpStatus) props.http_status = c.httpStatus;
    // Any message can hold a name (a workout's, a person's): the fingerprint never reads it.
    props.fingerprint = errorFingerprint(exception.type, frames, input.where, c.errorCode);
  }
  if (isAreaWhere(input.where)) {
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
  if (isClassifiedWhere(where)) {
    out.error_kind = (ERROR_KINDS as readonly unknown[]).includes(props.error_kind) ? props.error_kind : 'unknown';
    if (typeof props.error_code === 'string' && CODE_PATTERN.test(props.error_code)) out.error_code = props.error_code;
    const http = props.http_status;
    if (typeof http === 'number' && Number.isInteger(http) && http >= 100 && http <= 599) out.http_status = http;
    if (typeof props.fingerprint === 'string' && /^[0-9a-f]{12}$/.test(props.fingerprint)) out.fingerprint = props.fingerprint;
  }
  if (isAreaWhere(where)) {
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
export function clientErrorKey(props: Pick<ClientErrorProps, '$exception_list' | 'where'> & { fingerprint?: string | undefined }): string {
  const e = props.$exception_list[0];
  const frames = e.stacktrace?.frames ?? [];
  const top = frames[frames.length - 1];
  const place = top ? `${top.filename}:${top.lineno ?? ''}:${top.colno ?? ''}` : '';
  return `${props.where}|${e.type}|${place}${props.fingerprint ? `|${props.fingerprint}` : ''}`;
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

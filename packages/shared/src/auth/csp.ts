// Content-Security-Policy for the coach site and the admin site (written per request by each app's proxy.ts, with a
// fresh nonce that Next.js puts on its own scripts). Sent as Content-Security-Policy-Report-Only for now: browsers
// report what it would block in the console and block nothing, until it has been watched on staging (Turnstile,
// PostHog's recorder, Supabase Storage images, the YouTube player). Then the proxy switches the header name.
// frame-ancestors 'none' (no framing) is also sent, enforced, by next.config.ts.

export type CspSite = {
  nonce: string;
  /** NEXT_PUBLIC_SUPABASE_URL: REST, Auth, Storage (images, uploads) and Realtime (wss). */
  supabaseUrl: string | undefined;
  /** NEXT_PUBLIC_POSTHOG_HOST (coach site only). PostHog's other hosts are covered by https://*.posthog.com. */
  posthogHost?: string | undefined;
  /** The coach site embeds YouTube exercise videos and shows their thumbnails. */
  youtube?: boolean;
  /** The coach site opens Razorpay Checkout (script, popup frame, its API and logging, its images). */
  razorpay?: boolean;
  /** next dev needs eval for React's debugging. */
  dev: boolean;
};

export const CSP_HEADER = 'Content-Security-Policy-Report-Only';
/** Where browsers send what the policy would block (each app's src/app/csp-report/route.ts logs it). */
export const CSP_REPORT_PATH = '/csp-report';
/** Reporting API endpoint list for `report-to csp` (newer browsers); `report-uri` covers the rest. */
export const REPORTING_ENDPOINTS = `csp="${CSP_REPORT_PATH}"`;

const origin = (url: string | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** A random nonce for one response (128 bits, base64). */
export function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function buildCsp(site: CspSite): string {
  const supabase = origin(site.supabaseUrl);
  const supabaseWs = supabase ? supabase.replace(/^http/, 'ws') : null;
  const posthog = origin(site.posthogHost);
  const turnstile = 'https://challenges.cloudflare.com';
  const rzp = site.razorpay === true;
  const list = (...v: Array<string | null | false | undefined>) => v.filter(Boolean).join(' ');
  const directives: Array<[string, string]> = [
    ['default-src', "'self'"],
    // strict-dynamic: scripts that a nonced script loads (Turnstile's api.js through next/script, PostHog's recorder)
    // run; host lists are only a fallback for old browsers.
    ['script-src', list("'self'", `'nonce-${site.nonce}'`, "'strict-dynamic'", turnstile, rzp && 'https://checkout.razorpay.com', site.dev && "'unsafe-eval'")],
    // React style={} props and CSS modules' runtime need inline styles; styles can't run code.
    ['style-src', "'self' 'unsafe-inline'"],
    ['img-src', list("'self'", 'data:', 'blob:', supabase, site.youtube && 'https://img.youtube.com', site.youtube && 'https://i.ytimg.com', rzp && 'https://cdn.razorpay.com')],
    ['font-src', "'self' data:"],
    ['connect-src', list("'self'", supabase, supabaseWs, posthog, posthog && 'https://*.posthog.com', turnstile, rzp && 'https://api.razorpay.com', rzp && 'https://lumberjack.razorpay.com')],
    ['media-src', list("'self'", 'blob:', supabase)],
    ['frame-src', list(turnstile, site.youtube && 'https://www.youtube-nocookie.com', rzp && 'https://api.razorpay.com', rzp && 'https://checkout.razorpay.com')],
    ['worker-src', "'self' blob:"],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'self'"],
    ['frame-ancestors', "'none'"],
    ['report-uri', CSP_REPORT_PATH],
    ['report-to', 'csp'],
  ];
  return directives.map(([k, v]) => `${k} ${v}`).join('; ');
}

/**
 * Permissions-Policy: no camera, microphone, location, payment, USB and so on for this site or anything it embeds.
 * Passkeys (WebAuthn) stay allowed on the site itself. Photos are picked with a file input, which needs no permission.
 */
export const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'bluetooth=()',
  'hid=()',
  'magnetometer=()',
  'gyroscope=()',
  'accelerometer=()',
  'display-capture=()',
  'browsing-topics=()',
  'publickey-credentials-get=(self)',
  'publickey-credentials-create=(self)',
].join(', ');

// ---- /csp-report: what a browser sent, cut down to something safe to log ----

export type CspReport = Record<string, unknown>;

/** The fields worth reading from either format: report-uri ({"csp-report": {...}}) or report-to ([{type, body}]). */
export function cspReportSummaries(raw: unknown): CspReport[] {
  const pick = (r: Record<string, unknown>): CspReport => ({
    directive: r['effective-directive'] ?? r.effectiveDirective ?? r['violated-directive'],
    blocked: r['blocked-uri'] ?? r.blockedURL,
    page: r['document-uri'] ?? r.documentURL,
    source: r['source-file'] ?? r.sourceFile,
    line: r['line-number'] ?? r.lineNumber,
  });
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
  if (Array.isArray(raw)) return raw.slice(0, 10).flatMap((e) => (isObj(e) && isObj(e.body) ? [pick(e.body)] : []));
  if (isObj(raw) && isObj(raw['csp-report'])) return [pick(raw['csp-report'])];
  return [];
}

/** A URL as origin + path, with invite tokens and auth paths redacted; a keyword ("inline", "eval") as it is. */
export function safeUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return /^[a-z-]{1,20}$/i.test(v) ? v : undefined;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return /^[a-z-]{1,20}$/i.test(v) ? v : u.protocol.replace(':', '');
  const path = u.pathname
    .replace(/^\/invite\/[^/]+/, '/invite/…')
    .replace(/^\/auth\/.*/, '/auth/…');
  return `${u.origin}${path}`.slice(0, 300);
}

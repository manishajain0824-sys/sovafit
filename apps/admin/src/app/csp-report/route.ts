import { NextResponse, type NextRequest } from 'next/server';

// Where browsers report what the (report-only) Content-Security-Policy would have blocked (packages/shared/src/auth/
// csp.ts). Public: a signed-out page reports too. Logs one short line per report to the Worker logs, nothing else.

const MAX_BYTES = 8 * 1024;

type Report = Record<string, unknown>;

/** The fields worth reading from either format: report-uri ({"csp-report": {...}}) or report-to ([{type, body}]). */
function summaries(raw: unknown): Report[] {
  const pick = (r: Record<string, unknown>): Report => ({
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

const short = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : typeof v === 'number' ? v : undefined);

export async function POST(request: NextRequest) {
  const text = (await request.text().catch(() => '')).slice(0, MAX_BYTES);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  for (const r of summaries(raw)) {
    console.warn('csp-report', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, short(v)]))));
  }
  return new NextResponse(null, { status: 204 });
}

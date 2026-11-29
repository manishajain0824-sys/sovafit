import { NextResponse, type NextRequest } from 'next/server';
import { cspReportSummaries, safeUrl } from '@caltracker/shared';

// Where browsers report what the (report-only) Content-Security-Policy would have blocked (packages/shared/src/auth/
// csp.ts). Public: a signed-out page reports too. Logs one short line per report to the Worker logs, nothing else.
// URLs are cut to origin + path (no query: it may carry tokens), and invite and auth paths are redacted.

const MAX_BYTES = 8 * 1024;

/** The body, at most 8 KB (a bigger one is not read at all). */
async function readCapped(request: NextRequest): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function POST(request: NextRequest) {
  const text = await readCapped(request).catch(() => null);
  if (text === null) return new NextResponse(null, { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  for (const r of cspReportSummaries(raw)) {
    const line = {
      directive: typeof r.directive === 'string' ? r.directive.slice(0, 60) : undefined,
      blocked: safeUrl(r.blocked),
      page: safeUrl(r.page),
      source: safeUrl(r.source),
      line: typeof r.line === 'number' ? r.line : undefined,
    };
    console.warn('csp-report', JSON.stringify(line));
  }
  return new NextResponse(null, { status: 204 });
}

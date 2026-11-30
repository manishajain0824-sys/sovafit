import { requireAdmin } from '@/lib/admin';
import { UUID } from '@/lib/actions-shared';
import { eventResult, toCsv } from '@/lib/billing';
import { createServerSupabase } from '@/lib/supabase/server';

/**
 * Billing log CSV (same filters as the page: ?ws=<workspace id>&type=<event type>). Admins only; the database writes an
 * export_billing_log audit row for every download. Razorpay payloads are never included.
 */
export async function GET(request: Request) {
  await requireAdmin();
  const url = new URL(request.url);
  const ws = url.searchParams.get('ws');
  const type = url.searchParams.get('type');
  if (ws && !UUID.test(ws)) return new Response('Unknown coach', { status: 400 });
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_billing_events_export', { ...(ws ? { p_ws: ws } : {}), ...(type ? { p_type: type } : {}) });
  if (error) return new Response('Could not export the billing log', { status: 500 });
  const csv = toCsv(
    ['received_at', 'event_type', 'workspace', 'result', 'attempts', 'error', 'processed_at', 'razorpay_event_id'],
    data.map((e) => [e.received_at, e.event_type, e.workspace_name, eventResult(e).label, e.attempts, e.error, e.processed_at, e.razorpay_event_id]),
  );
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="billing-log-${date}.csv"`,
      'cache-control': 'no-store',
    },
  });
}

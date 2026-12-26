import { requireAdmin } from '@/lib/admin';
import { UUID } from '@/lib/actions-shared';
import { eventResult, toCsv } from '@/lib/billing';
import { isSameOrigin } from '@/lib/same-origin';
import { createServerSupabase } from '@/lib/supabase/server';

const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === 'string' && v !== '' ? v : null;
};

/**
 * Billing log CSV: a POST from the Billing log's "Download CSV" form (ws, type and test, the page's filters). Every
 * download writes an export_billing_log audit row, so it is a POST from this site only, never a link another site could
 * trigger. Admins only. Razorpay payloads are never included.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response('Forbidden', { status: 403 });
  await requireAdmin('owner');
  const form = await request.formData();
  const ws = field(form, 'ws');
  const type = field(form, 'type');
  const showTest = field(form, 'test') === '1';
  const flaggedOnly = field(form, 'flagged') === '1';
  if (ws && !UUID.test(ws)) return new Response('Unknown coach', { status: 400 });
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('admin_billing_events_export', {
    ...(ws ? { p_ws: ws } : {}),
    ...(type ? { p_type: type } : {}),
    p_show_test: showTest,
    p_flagged_only: flaggedOnly,
  });
  if (error) return new Response('Could not export the billing log', { status: 500 });
  const csv = toCsv(
    ['received_at', 'event_type', 'workspace', 'result', 'flag', 'attempts', 'error', 'processed_at', 'razorpay_event_id'],
    data.map((e) => [e.received_at, e.event_type, e.workspace_name, eventResult(e).label, e.flag, e.attempts, e.error, e.processed_at, e.razorpay_event_id]),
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

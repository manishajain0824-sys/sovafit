import Link from 'next/link';
import type { ReactNode } from 'react';
import { readUsage, usd, utcResetLabel, utcTimeLabel, type SovaUsage } from '@/lib/sova-usage';
import type { createServerSupabase } from '@/lib/supabase/server';
import styles from './sova-usage.module.css';
import { YourTime } from './your-time';

const Warn = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 4l9 16H3zM12 10v4M12 17v.5" />
  </svg>
);
const Stop = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="8" /><path d="M9.5 9.5h5v5h-5z" />
  </svg>
);

/** "1 Feb, 00:00 UTC (5:30 am your time)". */
export const ResetTime = ({ iso }: { iso: string }) => <>{utcResetLabel(iso)}<YourTime iso={iso} /></>;

function Note({ tone, icon, title, children, go }: { tone: 'warn' | 'error'; icon: ReactNode; title: string; children: ReactNode; go?: ReactNode }) {
  return (
    <div className={`${styles.note} ${styles[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
      {icon}
      <div>
        {title}
        <span>{children}</span>
      </div>
      {go}
    </div>
  );
}

const reachedAt = (u: SovaUsage) =>
  u.stopped_at ? <> at {utcTimeLabel(u.stopped_at)}<YourTime iso={u.stopped_at} /></> : null;

/** Health and Overview: Sova is stopped for every coach (for them it is an outage). */
export function SovaStoppedBanner({ usage }: { usage: SovaUsage | null }) {
  if (!usage?.stopped) return null;
  return (
    <Note tone="error" icon={<Stop />} title="Sova is stopped for every coach" go={<Link href="/sova-use" className={styles.go}>See Sova use</Link>}>
      The {usd(usage.limits.budget_micro_usd).replace('.00', '')} monthly budget was reached{reachedAt(usage)}. It starts again on <ResetTime iso={usage.resets_at} />.
    </Note>
  );
}

/** The Sova use page's own notes: near the budget ($80 or more), or reached. */
export function SovaBudgetNote({ usage, tone }: { usage: SovaUsage; tone: 'ok' | 'near' | 'reached' }) {
  const budget = usd(usage.limits.budget_micro_usd).replace('.00', '');
  if (tone === 'reached') {
    return (
      <Note tone="error" icon={<Stop />} title="Monthly budget reached: Sova is stopped for every coach">
        {usage.stopped_at ? <>It stopped at {utcTimeLabel(usage.stopped_at)}<YourTime iso={usage.stopped_at} /> and starts</> : 'It starts'} again on <ResetTime iso={usage.resets_at} />. Nothing else in Sovafit is affected.
      </Note>
    );
  }
  if (tone === 'near') {
    return (
      <Note tone="warn" icon={<Warn />} title="Near the monthly budget">
        {usd(usage.spent_micro_usd)} of {budget} used. At {budget} Sova stops for every coach until <ResetTime iso={usage.resets_at} />.
      </Note>
    );
  }
  return null;
}

/** The usage read for the banner; null (no banner) if it can't be read: the page itself never breaks for it. */
export async function loadSovaUsage(supabase: Awaited<ReturnType<typeof createServerSupabase>>): Promise<SovaUsage | null> {
  const { data, error } = await supabase.rpc('admin_assistant_usage');
  if (error) {
    console.error('sova usage: could not load', error.code ?? '');
    return null;
  }
  return readUsage(data);
}

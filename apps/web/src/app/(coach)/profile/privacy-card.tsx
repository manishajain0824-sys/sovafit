'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useRef, useState } from 'react';
import { SwitchRow } from '@/components/forms/switch-row';
import { Card, ErrorText } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { setUsageSharing } from '@/lib/analytics/client';
import { setShareUsage } from './actions';
import styles from './profile.module.css';

export const SHARE_USAGE_LABEL = 'Share anonymous usage statistics';
export const SHARE_USAGE_HELP =
  'Which pages and buttons get used, so we can make Sovafit easier. Never names, messages or client details. Applies on all your devices.';

/**
 * Profile › Privacy: the usage-statistics switch (privacy policy: consent can be withdrawn at any time). On for
 * everyone until switched off. Saves at once; off stops PostHog in this browser straight away, and the iPhone app and
 * the coach site on other devices stop at their next start. A failed save puts the switch back and says so.
 */
export function PrivacyCard({ initialShareUsage }: { initialShareUsage: boolean }) {
  const [on, setOn] = useState(initialShareUsage);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  // A second tap while a save is going is ignored.
  const busy = useRef(false);

  async function change(next: boolean) {
    if (busy.current) return;
    busy.current = true;
    setOn(next);
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      const outcome = await setShareUsage(next);
      if (!outcome.ok) {
        setOn(!next);
        setError(outcome.code);
        return;
      }
      setUsageSharing(outcome.on);
      setSaved(true);
    } catch (e) {
      setOn(!next);
      setError(failureCode(e, 'save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Card className={styles.card} aria-labelledby="privacy-heading" data-testid="privacy-card">
      <h2 id="privacy-heading" className={styles.sectionHeading}>
        Privacy
      </h2>
      <SwitchRow label={SHARE_USAGE_LABEL} help={SHARE_USAGE_HELP} checked={on} onChange={(next) => void change(next)} />
      <p className={styles.savedStatus} aria-live="polite" data-testid="privacy-status" data-ph-safe="">
        {pending ? 'Saving…' : saved ? 'Saved' : ''}
      </p>
      {error ? <ErrorText code={error} /> : null}
    </Card>
  );
}

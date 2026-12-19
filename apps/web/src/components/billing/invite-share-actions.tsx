'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { copyText } from '@/app/(coach)/help/copy-text';
import { Button, buttonClassName } from '@/components/ui';
import { shareMessage, whatsAppUrl } from '@/lib/referrals/view';
import styles from './invite-coach.module.css';

const noSubscribe = () => () => {};

/**
 * Copy link, and Share: the phone's share sheet where the browser has one (navigator.share), else a WhatsApp link with
 * the message filled in. The server and first paint show WhatsApp, so nothing flashes for browsers without a sheet.
 */
export function InviteShareActions({ link }: { link: string }) {
  const canShare = useSyncExternalStore(
    noSubscribe,
    () => typeof navigator !== 'undefined' && typeof navigator.share === 'function',
    () => false,
  );
  const [status, setStatus] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = (s: 'copied' | 'failed') => {
    setStatus(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(null), 2500);
  };
  const copy = async () => show((await copyText(link, { clipboard: navigator.clipboard, document })) ? 'copied' : 'failed');
  const share = async () => {
    try {
      await navigator.share({ title: 'Try Sovafit', text: shareMessage(link) });
    } catch {
      // Closed the share sheet, or the browser refused: nothing to do, Copy link is right there.
    }
  };

  return (
    <div className={styles.share}>
      <div className={styles.actions}>
        {canShare ? (
          <Button type="button" onClick={() => void share()} data-ph-capture-attribute-label="referral_share" phSafe>
            Share invite
          </Button>
        ) : (
          <a
            // ph-no-capture: the link carries the owner's code, so PostHog autocapture must not record the href.
            className={`${buttonClassName('primary')} ph-no-capture`}
            href={whatsAppUrl(shareMessage(link))}
            target="_blank"
            rel="noopener noreferrer"
            data-ph-capture-attribute-label="referral_whatsapp"
            data-ph-safe=""
          >
            Share on WhatsApp
          </a>
        )}
        <Button type="button" variant="secondary" onClick={() => void copy()} data-ph-capture-attribute-label="referral_copy" phSafe>
          {status === 'copied' ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <p className={styles.status} role="status" data-ph-safe="">
        {status === 'copied' ? 'Invite link copied.' : status === 'failed' ? 'Couldn’t copy. Press and hold the link to copy it.' : ''}
      </p>
    </div>
  );
}

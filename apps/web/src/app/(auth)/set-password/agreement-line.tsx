import { Fragment } from 'react';
import type { AgreementKind } from '@caltracker/shared';
import { SET_PASSWORD_TEXTS, SHOWN_FIELD, shownValue } from '@/lib/agreement-texts';
import styles from './set-password.module.css';

const LINKS: Partial<Record<AgreementKind, { href: string; label: string }>> = {
  terms: { href: '/terms', label: 'Terms' },
  privacy: { href: '/privacy', label: 'Privacy Policy' },
  refunds: { href: '/refund', label: 'Refund and cancellation policy' },
};

/** "By setting your password you agree to …", with the note of what was shown that is saved with the password. */
export function AgreementLine({ texts = SET_PASSWORD_TEXTS }: { texts?: readonly AgreementKind[] }) {
  return (
    <>
      <input type="hidden" name={SHOWN_FIELD} value={shownValue(texts)} />
      <p className={styles.agree}>
        By setting your password you agree to the{' '}
        {texts.map((kind, i) => (
          <Fragment key={kind}>
            {i === 0 ? '' : i === texts.length - 1 ? ' and ' : ', '}
            <a href={LINKS[kind]?.href}>{LINKS[kind]?.label}</a>
          </Fragment>
        ))}
        .
      </p>
    </>
  );
}

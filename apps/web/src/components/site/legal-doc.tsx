import { Fragment, type ReactNode } from 'react';
import { SUPPORT_EMAIL } from '@caltracker/shared';
import { LEGAL_IDENTITY, LEGAL_IDENTITY_IS_PLACEHOLDER, type LegalIdentityField } from '@/lib/marketing/legal-identity';
import { cx } from './cx';
import { SiteShell, type SitePage } from './shell';
import type { Site } from './site';

// The public site's legal pages (terms, privacy, refund): one frame, so the three drafts read the same way. While
// gate.ts SITE_LEGAL_FINAL is false these drafts are only seen by previewers; sovafit.app/privacy and /terms stay on
// the existing pages in app/(legal). Owner's readable copy and decisions: ~/sovafit-ops/legal/sovafit-legal-drafts.md.

export type LegalSection = { id: string; title: string; body: ReactNode };

/** A blank the owner (or their accountant) fills in before publishing, e.g. [REGISTERED ADDRESS]. */
export function Ph({ children }: { children: ReactNode }) {
  return <span className={cx('todo')}>{children}</span>;
}

/**
 * Who runs Sovafit (lib/marketing/legal-identity.ts). Shown as a placeholder pill while those values are made up, so
 * nobody mistakes them for the real ones.
 */
export function Who({ field }: { field: LegalIdentityField }) {
  const value = LEGAL_IDENTITY[field];
  return LEGAL_IDENTITY_IS_PLACEHOLDER ? <Ph>{value}</Ph> : <>{value}</>;
}

/** The Grievance Officer's address as a mailto link. */
export function GrievanceMail() {
  const email = LEGAL_IDENTITY.grievanceEmail;
  return <a href={`mailto:${email}`}>{email}</a>;
}

/** The support address as a mailto link. */
export function Mail() {
  return <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;
}

function DraftIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5M12 16v.5" />
    </svg>
  );
}

export function LegalDoc({
  site,
  current,
  title,
  lede,
  short,
  sections,
}: {
  site: Site;
  current: SitePage;
  title: string;
  lede: ReactNode;
  /** "The short version": a few plain lines above the full text. */
  short: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <SiteShell site={site} current={current}>
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>{title}</h1>
          <p className={cx('draft')}>
            <DraftIcon />
            Draft. To be finalised before launch.
          </p>
          <p className={cx('lede')}>{lede}</p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap lgrid')}>
          <div className={cx('doc')}>
            <p className={cx('meta')}>
              Last updated: 11 December 2026 · Version 1.0
            </p>
            <div className={cx('short')}>
              <h2 id="short-version">The short version</h2>
              {short}
            </div>
            {sections.map((s) => (
              <Fragment key={s.id}>
                <h2 id={s.id}>{s.title}</h2>
                {s.body}
              </Fragment>
            ))}
          </div>
          <nav className={cx('toc')} aria-label="On this page">
            <p>On this page</p>
            <ol>
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>{s.title}</a>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </section>
    </SiteShell>
  );
}

import { Fragment, type ReactNode } from 'react';
import { SUPPORT_EMAIL } from '@caltracker/shared';
import { LEGAL_IDENTITY, LEGAL_IDENTITY_IS_PLACEHOLDER, type LegalIdentityField } from '@/lib/marketing/legal-identity';
import { cx } from './cx';
import { SiteShell, type SitePage } from './r7/shell';
import type { Site } from './site';

// The public site's legal pages (terms, privacy, refund): one frame, so the three pages read the same way. While
// gate.ts SITE_LEGAL_FINAL is false these pages are only seen by previewers; sovafit.app/privacy and /terms stay on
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

/** Who we are, in the form the E-Commerce Rules ask for, as the owner decided (20 Dec 2026): trade name, city and support email only. */
export function SellerBlock() {
  return (
    <>
      <Who field="name" />, a sole proprietorship (“Sovafit”, “we”, “us”), <Who field="address" />. Email: <Mail />.
    </>
  );
}

/** The Grievance Officer line: name, designation, city, email. */
export function GrievanceLine() {
  return (
    <>
      <Who field="grievanceOfficer" />, <Who field="address" />. Email: <GrievanceMail />.
    </>
  );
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

export function LegalDoc({
  site,
  current,
  title,
  lede,
  updated,
  short,
  sections,
}: {
  site: Site;
  current: SitePage;
  title: string;
  lede: ReactNode;
  /** The day this page's text last changed, as shown: "20 December 2026". Each page has its own. */
  updated: string;
  /** "The short version": a few plain lines above the full text. */
  short: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <SiteShell site={site} current={current}>
      <section className={cx('phead plain')}>
        <div className={cx('wrap in')}>
          <h1 className={cx('h1')}>{title}</h1>
          <p className={cx('lede')}>{lede}</p>
        </div>
      </section>
      <section className={cx('sec')}>
        <div className={cx('wrap lgrid')}>
          <div className={cx('doc')}>
            <p className={cx('meta')}>
              Last updated: {updated} · Version 1.0
            </p>
            <div className={cx('docShort')}>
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

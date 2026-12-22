import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { SiteForm } from '@/components/site/site-form';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { LEGAL_IDENTITY } from '@/lib/marketing/legal-identity';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';

// Contact (r7). One job: reach a person fast. The form comes first; the facts beside it are the ones already promised.
export const metadata: Metadata = {
  title: { absolute: 'Contact Sovafit' },
  description: 'Talk to the Sovafit team. A person replies, usually within one working day.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  return (
    <SiteShell site={site} current="contact">
      <section className={s.pageHead}>
        <div className={s.wrap}>
          <h1 className={s.h1}>Talk to us</h1>
          <p className={s.lede}>A person reads every message and writes back, usually within one working day.</p>
        </div>
      </section>
      <section className={s.secTight}>
        <div className={`${s.wrap} ${s.formGrid}`}>
          <div className={s.formPanel}>
            <h2 className={s.h3}>Send a message</h2>
            <SiteForm kind="contact" siteKey={turnstileSiteKey()} />
          </div>
          <aside className={s.aside} aria-label="Other ways to reach us">
            <h2 className={s.h3}>Or email</h2>
            <p className={s.mail}>
              <a className={s.link} href={`mailto:${LEGAL_IDENTITY.supportEmail}`}>
                {LEGAL_IDENTITY.supportEmail}
              </a>
            </p>
            <h2 className={s.h3}>What people write about</h2>
            <ul className={s.featList}>
              <li>
                <b>More than 50 clients</b>
                <span>Tell us about your roster and we will set up a plan.</span>
              </li>
              <li>
                <b>Gym plans</b>
                <span>
                  Ask about plans for a team of trainers, or{' '}
                  <a className={s.link} href={href('/gyms')}>
                    leave your email
                  </a>
                  .
                </span>
              </li>
              <li>
                <b>Help with your account</b>
                <span>Use the email you signed up with, so we can find your account.</span>
              </li>
            </ul>
            <p className={s.about}>
              {LEGAL_IDENTITY.name}, {LEGAL_IDENTITY.address}. We reply by email, usually within one working day. Sovafit is a digital
              service: nothing is shipped, and access starts right after sign-up or approval.
            </p>
            <p className={s.about}>
              Sovafit is coaching software for personal trainers in the USA and India: a website for coaches and a free
              iPhone app (Android coming soon) for their clients.
            </p>
          </aside>
        </div>
      </section>
    </SiteShell>
  );
}

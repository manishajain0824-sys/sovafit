import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { loadSite, type SitePageProps } from '@/components/site/site';

// About (r7). Who Sovafit is and what it does, in plain words: only things that exist today.
export const metadata: Metadata = {
  title: { absolute: 'About Sovafit' },
  description: 'Sovafit is coaching software for personal trainers, run by Sovafit Technologies in New Delhi, India.',
};

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  return (
    <SiteShell site={site} current="about">
      <section className={s.pageHead}>
        <div className={s.wrap}>
          <h1 className={s.h1}>About Sovafit</h1>
          <p className={s.lede}>Coaching software for personal trainers who assess first.</p>
        </div>
      </section>
      <section className={s.secTight}>
        <div className={s.wrap}>
          <h2 className={s.h3}>Who we are</h2>
          <p>
            Sovafit is run by Sovafit Technologies, a business based in New Delhi, India. We build the tools a personal
            trainer uses with clients every week, and we answer our own email.
          </p>
          <h2 className={s.h3}>What Sovafit does</h2>
          <p>
            Coaches get a website to assess how a client moves, build and assign workout programs, log in-person
            sessions, track progress including InBody scans, message clients and run a private community. Clients get a
            free iPhone app (Android coming soon) to see their week, log workouts and food, and earn badges.
          </p>
          <p>
            Sovafit is a digital service: there is nothing to ship. See{' '}
            <a className={s.link} href={href('/features')}>
              features
            </a>{' '}
            and{' '}
            <a className={s.link} href={href('/pricing')}>
              pricing
            </a>
            , or{' '}
            <a className={s.link} href={href('/contact')}>
              contact us
            </a>{' '}
            at{' '}
            <a className={s.link} href="mailto:support@sovafit.app">
              support@sovafit.app
            </a>
            .
          </p>
          <p>
            Our{' '}
            <a className={s.link} href={href('/terms')}>
              terms
            </a>
            ,{' '}
            <a className={s.link} href={href('/privacy')}>
              privacy policy
            </a>{' '}
            and{' '}
            <a className={s.link} href={href('/refund')}>
              refund and cancellation policy
            </a>{' '}
            explain how we handle your account, your data and payments.
          </p>
        </div>
      </section>
    </SiteShell>
  );
}

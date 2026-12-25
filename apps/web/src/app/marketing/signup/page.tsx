import { TRIAL_LENGTH } from '@/lib/marketing/trial-copy';
import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { SignupForm } from '@/components/site/signup-form';
import { SiteForm } from '@/components/site/site-form';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { SIGNUP_TEXTS, shownValue } from '@/lib/agreement-texts';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';
import { billingEnabled } from '@/lib/marketing/signup-db';

// Sign-up (r7). One job: start the trial with no friction, so the form is on screen at once on a phone, under a slim
// header. The trial form while app_config.billing_enabled is true; until then the request-access form (MJ, 20 Dec).
export async function generateMetadata(): Promise<Metadata> {
  if (!(await billingEnabled())) {
    return {
      title: { absolute: 'Request access to Sovafit' },
      description: 'Tell us about your coaching and we will email you to set up your account.',
    };
  }
  return {
    title: { absolute: 'Start your Sovafit free trial' },
    description: `Start your free trial: ${TRIAL_LENGTH}, every feature, up to 15 clients, no card.`,
  };
}

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { href } = site;
  const legal = (verb: string) => (
    <p className={s.legal}>
      {verb} you agree to the <a href={href('/terms')}>Terms</a>, <a href={href('/privacy')}>Privacy Policy</a> and{' '}
      <a href={href('/refund')}>Refund and cancellation policy</a>.
    </p>
  );
  return (
    <SiteShell site={site} current="signup" slim>
      <section className={s.signHead}>
        <div className={`${s.wrap} ${s.signGrid}`}>
          <div className={s.signForm}>
            {site.trialOpen ? (
              <>
                <h1 className={s.h1s}>Start your free trial</h1>
                <p className={s.signLede}>{TRIAL_LENGTH}, every feature, up to 15 clients. No card.</p>
                <SignupForm siteKey={turnstileSiteKey()} country={site.country} legal={legal('By signing up')} shown={shownValue(SIGNUP_TEXTS)} />
              </>
            ) : (
              <>
                <h1 className={s.h1s}>Request access</h1>
                <p className={s.signLede}>Tell us a little about you. We will email you to set up your account.</p>
                <SiteForm kind="access" siteKey={turnstileSiteKey()} country={site.country} legal={legal('By requesting access')} />
              </>
            )}
          </div>
          <aside className={s.signAside} aria-labelledby="day-one">
            <h2 className={s.h3} id="day-one">
              What you get on day one
            </h2>
            <ul className={s.featList}>
              <li>
                <b>Today</b>
                <span>Build your first program and invite a client to the app.</span>
              </li>
              <li>
                <b>Your coach website</b>
                <span>Build workouts and programs, and see your client list, from any computer.</span>
              </li>
              <li>
                <b>A free app for clients</b>
                <span>Invite clients by email. They download the iPhone app (Android coming soon) and see today’s workout.</span>
              </li>
              {site.trialOpen ? (
                <li>
                  <b>After {TRIAL_LENGTH}</b>
                  <span>You move to the Free plan (5 clients) unless you choose a paid one. Nothing is deleted if you change plans.</span>
                </li>
              ) : null}
              <li>
                <b>Help from a person</b>
                <span>
                  Questions about setting up?{' '}
                  <a className={s.link} href={href('/contact')}>
                    Send us a message
                  </a>
                  .
                </span>
              </li>
            </ul>
          </aside>
        </div>
      </section>
    </SiteShell>
  );
}

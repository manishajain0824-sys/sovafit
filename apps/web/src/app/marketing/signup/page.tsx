import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { Screen } from '@/components/site/r7/shot';
import { SiteForm } from '@/components/site/site-form';
import { SignupForm } from '@/components/site/signup-form';
import { loadSite, type SitePageProps } from '@/components/site/site';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';
import { billingEnabled } from '@/lib/marketing/signup-db';

// Sign-up (r7). One job: start the trial with no friction, so the form is on screen at once on a phone, under a slim
// header. While app_config.billing_enabled is false (today): the "Request access" form, which emails support. When it
// is switched on: self sign-up (billing spec §4 step 2). Both forms and their states are unchanged. There are no plan
// chips: the trial is the same whichever plan comes after it.
export async function generateMetadata(): Promise<Metadata> {
  return (await billingEnabled())
    ? { title: { absolute: 'Start your Sovafit free trial' }, description: 'Start your 30-day free trial. Every feature, up to 15 clients.' }
    : {
        title: { absolute: 'Request your Sovafit free trial' },
        description: 'Request your 30-day Sovafit free trial: every feature, up to 15 clients, no card.',
      };
}

export default async function Page({ searchParams }: SitePageProps) {
  const [site, open] = await Promise.all([loadSite(searchParams), billingEnabled()]);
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
            {open ? (
              <>
                <h1 className={s.h1s}>Start your 30‑day free trial</h1>
                <p className={s.signLede}>Every feature, up to 15 clients.</p>
                <SignupForm siteKey={turnstileSiteKey()} country={site.country} legal={legal('By signing up')} />
              </>
            ) : (
              <>
                <h1 className={s.h1s}>Request your 30‑day free trial</h1>
                <p className={s.signLede}>
                  Every feature, up to 15 clients. Sign-up opens soon: send your details and we set up your account,
                  usually within one working day.
                </p>
                <SiteForm kind="access" siteKey={turnstileSiteKey()} country={site.country} legal={legal('By sending this')} />
              </>
            )}
          </div>
          <aside className={s.signAside} aria-labelledby="day-one">
            <h2 className={s.h3} id="day-one">
              What you get on day one
            </h2>
            <ul className={s.featList}>
              <li>
                <b>{open ? 'Today' : 'Once your account is ready'}</b>
                <span>Build your first program and invite a client to the app.</span>
              </li>
              <li>
                <b>Your coach website</b>
                <span>Build workouts and programs, and see your client list, from any computer.</span>
              </li>
              <li>
                <b>A free app for clients</b>
                <span>Invite clients by email. They download the app on iPhone or Android and see today’s workout.</span>
              </li>
              <li>
                <b>After 30 days</b>
                <span>You move to the Free plan (5 clients) unless you choose a paid one. Nothing is deleted if you change plans.</span>
              </li>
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
            <figure className={s.signShot}>
              <Screen
                className={s.shot}
                name="cw-builder"
                size={{ w: 1160, h: 730 }}
                phone={{ w: 460, h: 400 }}
                alt="The workout builder on the coach website: a warm-up and a main section with a superset"
              />
            </figure>
          </aside>
        </div>
      </section>
    </SiteShell>
  );
}

import type { Metadata } from 'next';
import s from '@/components/site/r7/r7.module.css';
import { SiteShell } from '@/components/site/r7/shell';
import { Photo } from '@/components/site/r7/shot';
import { SiteForm } from '@/components/site/site-form';
import { loadSite, type SitePageProps, price } from '@/components/site/site';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';

// Gyms (r7). One job: say honestly that gym plans are coming, and take an email for when they open.
export const metadata: Metadata = {
  title: { absolute: 'Sovafit gym plans' },
  description: 'Sovafit gym plans for teams of trainers: coming soon.',
};

const PLANS = [
  { key: 'gym.0', name: 'Gym Starter', size: '4 trainers, 100 clients' },
  { key: 'gym.1', name: 'Gym Growth', size: '8 trainers, 250 clients' },
  { key: 'gym.2', name: 'Gym Pro', size: '12 trainers, 500 clients' },
];

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  const { region, href, claims } = site;
  return (
    <SiteShell site={site} current="gyms">
      <section className={s.pageHead}>
        <div className={`${s.wrap} ${s.gymGrid}`}>
          <div>
            <h1 className={s.h1}>Gym plans are coming soon</h1>
            <p className={s.lede}>
              For gyms and studios with a team of trainers. Same features as every coach plan, with seats for your
              trainers.
            </p>
            <div className={s.formPanel}>
              <h2 className={s.h3}>Hear when they open</h2>
              <p className={s.formNote}>Leave your email and we will tell you when gym plans open. One email, no newsletter.</p>
              <SiteForm kind="gym" siteKey={turnstileSiteKey()} />
            </div>
          </div>
          <Photo
            name="group-class"
            size={{ w: 1200, h: 1200 }}
            alt="A small group trains together with dumbbells in a bright studio"
            eager
            className={s.gymPhoto}
          />
        </div>
      </section>

      <section className={s.sec} aria-labelledby="gp-h">
        <div className={s.wrap}>
          <div className={s.head}>
            <h2 className={s.h2} id="gp-h">
              Planned prices
            </h2>
            <p className={s.sub}>Every coaching feature, plus seats for your trainers, room for your members and the same free client app.</p>
          </div>
          <div className={`${s.plans} ${s.plans3}`}>
            {PLANS.map((p) => (
              <div key={p.key} className={s.plan}>
                <span className={s.planName}>{p.name}</span>
                <span className={s.who}>{p.size}</span>
                <span className={s.price}>
                  <span data-p={p.key}>{price(region, p.key)}</span>
                  <small>a month</small>
                </span>
              </div>
            ))}
          </div>
          <p className={s.priceNote}>
            {region === 'in' && claims.gstRegistered ? 'All prices include GST. ' : ''}Prices are planned and may change
            before launch.
          </p>
        </div>
      </section>

      <section className={s.sec}>
        <div className={s.wrap}>
          <div className={s.ctaBand}>
            <div>
              <h2 className={s.h2}>Coaching on your own today?</h2>
              <p className={s.sub}>The coach plans are open now, from Free for up to 5 clients to Studio for up to 50.</p>
            </div>
            <div className={s.ctaPair}>
              <a className={s.btn} href={href('/signup')}>
                Start 30-day free trial
              </a>
              <a className={s.link} href={href('/pricing')}>
                See coach plans
              </a>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

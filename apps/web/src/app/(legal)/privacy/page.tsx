import type { Metadata } from 'next';
import { PRIVACY_LAST_UPDATED } from '../last-updated';
import { LegalHeading, LegalSection, SupportEmail } from '../legal-page';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Privacy policy' };

// Copy from the approved Privacy board (account canvas). It names only Sovafit and the support address.
export default function PrivacyPage() {
  return (
    <>
      <LegalHeading title="Privacy policy" updated={PRIVACY_LAST_UPDATED} />
      <div className={styles.summary}>
        <p className={styles.summaryTitle}>The short version</p>
        <p>
          Your coach sees your training, food and body data so they can coach you. We never sell your data or show ads. You can
          delete your account and everything in it from the app at any time.
        </p>
      </div>
      <LegalSection title="Who we are">
        <p>
          Sovafit is a coaching app for adults 18 and over. For anything about your data or this policy, email <SupportEmail />.
        </p>
      </LegalSection>
      <LegalSection title="What we collect">
        <p>
          Your name, email and date of birth, and your sex if you choose to add it; workouts, sets and personal bests; meals and food targets; body scans and goals; messages, photos
          and community posts; your phone’s notification token; and how you use the app (taps and screens) to improve it.
        </p>
        <p>
          We ask for your date of birth to confirm you’re 18 or over and so your coach knows your age. Only you and your coach
          can see it, and it is never part of usage statistics.
        </p>
        <p>
          Adding your sex is optional (Female, Male or Prefer not to say). We use it only to show the typical range for your
          age and sex on Metrics. Only you and your coach can see it, and it is never part of usage statistics.
        </p>
        <p>
          Usage statistics know you only by a random account number, never by your name or email. We don’t record screens or
          sessions in the app or on the coach website.
        </p>
        <p>
          When something breaks, we also get a crash report: the kind of error and where in our code it happened, never what
          was on your screen or anything you typed. It follows the same &ldquo;Share anonymous usage statistics&rdquo; switch.
        </p>
      </LegalSection>
      <LegalSection title="Who can see it">
        <p>
          Your coach sees your training, food, body data and messages. Other clients see only what you post in your coach’s
          community. Sovafit staff look at accounts only to fix problems, and we keep a log of key staff actions, such as opening an
          account in support view.
        </p>
      </LegalSection>
      <LegalSection title="Apple Health">
        <p>
          If you turn it on in the app, Sovafit reads these from Apple Health: weight, body fat, lean body mass, VO2 max, waist
          size, resting heart rate, heart rate variability, respiratory rate, steps and sleep. Nothing else, and only after you
          say yes.
        </p>
        <p>
          Your coach sees these values next to the ones you log yourself. We never use Apple Health data for ads, never sell
          it, and never write anything back to Apple Health. It is deleted with your account. You can turn it off any time in
          the app, or on your iPhone in Settings › Health.
        </p>
      </LegalSection>
      <LegalSection title="Services we use">
        <p>
          Supabase (database and file storage), Cloudflare (website), Resend (emails), Apple (notifications) and PostHog (usage
          statistics). They only process data to run Sovafit.
        </p>
      </LegalSection>
      <LegalSection title="Deleting your data">
        <p>
          Settings → Delete account erases your account and everything in it from Sovafit right away. Copies in our
          backups and usage statistics take longer to clear: they’re gone within 30 days. Coaches can close their account by
          emailing <SupportEmail />.
        </p>
      </LegalSection>
      <LegalSection title="Your rights">
        <p>
          You can ask for a copy of your data or to correct it by emailing <SupportEmail />. We reply within 30 days.
        </p>
      </LegalSection>
    </>
  );
}

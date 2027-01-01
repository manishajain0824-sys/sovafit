import type { Metadata } from 'next';
import { PRIVACY_LAST_UPDATED, PRIVACY_DRAFT_UNDER_REVIEW } from '../last-updated';
import { LegalHeading, LegalSection, SupportEmail } from '../legal-page';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Privacy policy' };

// Copy from the approved Privacy board (account canvas). It names only Sovafit and the support address.
export default function PrivacyPage() {
  return (
    <>
      <LegalHeading title="Privacy policy" updated={PRIVACY_LAST_UPDATED} draft={PRIVACY_DRAFT_UNDER_REVIEW} />
      <div className={styles.summary}>
        <p className={styles.summaryTitle}>The short version</p>
        <p>
          Your coach sees your training, food and body data so they can coach you. We never sell your data or show ads. You can
          delete your account and everything in it from the app at any time.
        </p>
      </div>
      <LegalSection title="Who we are">
        <p>
          Sovafit is a coaching app for adults 18 and over, run by Sovafit Technologies, New Delhi,
          India. For anything about your data or this policy, email <SupportEmail />.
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
          If you are a coach, Sovafit also keeps your <b>Sova use:</b> how many times you used Sova each day and what it
          cost, kept 35 days, never what you asked. Each of your assistant chats is deleted
          90 days after its last message. Only you can see them.
          Sovafit staff don’t read them. You can delete one chat or all of them at any time.
        </p>
        <p>
          When something breaks, we also get a crash report: the kind of error and where in our code it happened, never what
          was on your screen or anything you typed. It follows the same &ldquo;Share anonymous usage statistics&rdquo; switch.
        </p>
      </LegalSection>
      <LegalSection title="Who can see it">
        <p>
          Your coach sees your training, food, body data and messages. Other clients see your posts, comments and
          reactions in your coach’s community, with your name and photo, and anything you switch on for your profile card. In a
          group chat, the other members see your first name and photo, even if you never write, and the messages and reactions you send.
          Those messages stay in the chat after you leave it. Sovafit staff look at accounts only to fix problems, and we keep a log of key staff actions, such as opening an
          account in support view.
        </p>
        <p>
          <b>Turning Sova off for your data:</b> you can stop Sova looking up your data from then on, at any
          time in the app: Profile, then “My coach’s AI assistant may read my data”. What your coach types to
          Sova, or what is written in other people’s messages that Sova reads, can still reach Anthropic and may
          mention you. Your coach can still see your data and help you as before.
        </p>
      </LegalSection>
      <LegalSection title="Apple Health and Health Connect">
        <p>
          If you turn it on in the app, Sovafit reads these from Apple Health (iPhone): weight, body fat, lean body mass, VO2
          max, waist size, resting heart rate, heart rate variability, respiratory rate, steps and sleep. On Android it reads
          the same from Health Connect, except waist size, which Health Connect doesn’t have. Nothing else, and only after you
          say yes.
        </p>
        <p>
          Your coach sees these values next to the ones you log yourself. We never use Apple Health or Health Connect data for
          ads, never sell it, and never write anything back to Apple Health or Health Connect. It is deleted with your account.
        </p>
        <p>
          You can turn it off any time in the app (Settings › Connections). On your iPhone you can also remove access in
          Settings › Health › Data Access &amp; Devices › Sovafit. On Android, open Health Connect › App permissions › Sovafit
          and turn off any reading, or remove all access.
        </p>
        <p>
          Sovafit’s use of information received from Health Connect adheres to the{' '}
          <a href="https://support.google.com/googleplay/android-developer/answer/12991134">Health Connect Permissions policy</a>,
          including the Limited Use requirements. We use Health Connect data only to show it in your Metrics and to your coach,
          we don’t transfer it to anyone except to run Sovafit (the services below), and no person reads it except your coach,
          or Sovafit staff when you ask for help, for security, or when the law requires it. We never use it to decide credit,
          lending, insurance or employment. Health readings are never sent to our usage statistics or crash reports.
        </p>
      </LegalSection>
      <LegalSection title="Services we use">
        <p>
          Supabase (database and file storage), Cloudflare (website), Resend (emails), Apple (iPhone notifications), Google
          (Android notifications, through Firebase Cloud Messaging), Google Play (Android app downloads and updates) and
          PostHog (usage statistics). They only process data to run Sovafit.
        </p>
        <p>
          <b>Sova, the AI assistant for coaches:</b> your coach can ask Sova, an AI assistant in Sovafit, about
          their clients. To answer, Sovafit sends what your coach types and the data needed for the question to
          Anthropic (the company behind Claude, in the United States): your name and whether you are active,
          when you joined and last trained, your workouts from the last 7 days (names, done or missed) and
          recent messages between you and your coach. Sova also uses your calorie targets, meal and workout plans and
          food notes to build plans for your coach. Anything written in your messages is included. Photos, documents,
          health app readings, body measurements, email addresses and phone numbers are not looked up by Sova. Anthropic says it does not train its
          models on this data by default and normally deletes it within 30 days; content it flags for misuse can
          be kept longer.
        </p>
        <p>
          Your coach’s conversations with the AI assistant can include details about you. They are saved in Sovafit so your
          coach can come back to them, and only that coach can read them. Chats linked to you are deleted when you leave your
          coach or delete your account, and every chat is
          deleted 90 days after its last message (backup copies expire within 12 months after that). A message Sova drafts is sent to you only
          when your coach confirms it. When your coach rates an answer from Sova with a thumb up or down, we keep the kind
          of answer, the thumb and any reason they pick, linked to your coach’s account. Your coach’s question is kept
          only if they choose to share it with Sovafit; it may mention you, and only Sovafit staff can read it. We delete
          all of this after 30 days, and at once if your coach deletes their account.
        </p>
      </LegalSection>
      <LegalSection title="Deleting your data">
        <p>
          Settings → Delete account erases your account and everything in it from Sovafit right away. Copies in our
          usage statistics are gone within 30 days, and backups when they expire, within 12 months. Coaches can close their account by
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

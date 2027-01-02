import type { Metadata } from 'next';
import { PRIVACY_LAST_UPDATED } from '@/app/(legal)/last-updated';
import { GrievanceLine, LegalDoc, Mail, SellerBlock, type LegalSection } from '@/components/site/legal-doc';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit privacy policy' },
  description: 'Sovafit privacy policy.',
};

// Every data item, provider and retention period here comes from the code; the table it
// was derived from is ~/sovafit-ops/legal/data-inventory.md. It carries the commitments of the older policy in
// app/(legal)/privacy (date of birth, sex and crash reports included); that page states the same backup period (12 months).

const SECTIONS: LegalSection[] = [
  {
    id: 'who-we-are',
    title: '1. Who we are and who is responsible',
    body: (
      <>
        <p>
          Sovafit is run by <SellerBlock /> For anything about your data, email <Mail />.
        </p>
        <p>Two kinds of data are in Sovafit, and different people are responsible for each:</p>
        <ul>
          <li>
            <b>Coaching data</b> is what a coach records about their clients, and what clients log for their coach:
            workouts, food, body data, injuries, assessments, notes, forms and messages. The coach decides what to record
            and why, so the coach is responsible for it (under India’s Digital Personal Data Protection Act, 2023, the
            coach is the “data fiduciary”). We store and process it for the coach, as their “data processor”. Sovafit is itself responsible for account data, sign-in security, billing and usage statistics, and for honouring a client’s own requests to see or delete their data, even where that removes records a coach holds in Sovafit.
          </li>
          <li>
            <b>Our own data</b> is what we need to run Sovafit as a business: accounts and sign-in, security, billing,
            support emails and usage statistics. For this, we are responsible.
          </li>
        </ul>
        <p>
          If you are a client, you can ask your coach or us about any of your data. We will answer you, or pass your
          request to your coach and help them answer it.
        </p>
      </>
    ),
  },
  {
    id: 'what-we-collect',
    title: '2. What we collect',
    body: (
      <>
        <h3>If you are a client</h3>
        <ul>
          <li>
            <b>Account:</b> your name and email (from your coach’s invitation), password (stored only in scrambled form),
            profile photo and bio, time zone and units.
          </li>
          <li>
            <b>Date of birth and sex:</b> your date of birth, to confirm you are 18 or over and so your coach knows your
            age, and your sex if you choose to add it (Female, Male or Prefer not to say), used only to show the typical
            range for your age and sex on Metrics. Only you and your coach can see them, and they are never part of usage
            statistics.
          </li>
          <li>
            <b>Training:</b> workouts, sets, reps, weights, times, notes, personal bests, streaks and stickers.
          </li>
          <li>
            <b>Food:</b> meals, food targets and meal photos.
          </li>
          <li>
            <b>Body and health:</b> body scans such as InBody (weight, body fat, muscle and other values, and a photo or PDF
            of the printout), body measurements, goals, and readings from Apple Health or Health Connect if you turn it on (section 3).
          </li>
          <li>
            <b>What your coach records about you:</b> injuries and limitations, assessments (for example posture, movement
            tests and muscles to work on), private coach notes, tasks your coach sets you, documents your coach uploads,
            and sessions your coach logs for you.
          </li>
          <li>
            <b>Forms:</b> your answers to forms your coach sends. These may include health questions your coach asks.
          </li>
          <li>
            <b>Messages and community:</b> messages, photos and reactions you send your coach or in your coach’s group chats;
            posts, photos, comments and reactions in your coach’s community; and your reports and blocks.
          </li>
          <li>
            <b>Notifications:</b> your phone’s notification token, the app version and your notification choices.
          </li>
        </ul>
        <h3>If you are a coach</h3>
        <ul>
          <li>
            <b>Account:</b> your name, business name, email, password (stored only in scrambled form), your date of birth if you
            give it (to confirm you are 18 or over), profile photo, bio,
            time zone, and your space’s name and branding.
          </li>
          <li>
            <b>Sign-in security:</b> your two-step sign-in method (authenticator app or passkeys), recovery codes (stored
            only in scrambled form), the names of devices you trust (such as “iPhone” or “Mac”) and a record of security
            events such as failed codes or a password change.
          </li>
          <li>
            <b>Sign-up:</b> the country your connection comes from (to set rupee or dollar prices), your time zone, a
            simplified form of your email address and of your business name (to allow one free trial per person), and a
            one-time code we email you, stored only in scrambled form for 15 minutes.
          </li>
          <li>
            <b>Billing:</b> your plan and its status, your Razorpay customer and subscription numbers, and for each payment
            the amount, currency, fees, tax, payment method, card network, last four digits and issuing country of the card,
            or your UPI ID, and any referral or promo code you used. Razorpay holds your full card details; we never see
            them.
          </li>
          <li>
            <b>Your content:</b> workouts, programs, exercises and photos, forms, meal ideas, notes and messages.
          </li>
          <li>
            <b>Sova use:</b> how many times you used Sova each day and what it cost, kept 35 days, never what you asked.
          </li>
          <li>
            <b>Sova chats:</b> Each of your assistant chats is deleted 90 days after its last message. Only you can see them. Sovafit staff don’t read
            them. You can delete one chat or all of them at any time.
          </li>
        </ul>
        <h3>From everyone</h3>
        <ul>
          <li>
            <b>Usage statistics:</b> which screens and pages are opened, taps and clicks (with all text hidden), how long
            things take, error codes, and the device type and operating system. These know you only by a random account
            number and your coach’s space number, never by your name or email. Our apps remove the IP address from usage statistics events before sending them, and IP-based location lookup is turned off. We don’t record screens or sessions in the app or on the coach website. You can turn
            usage statistics off with the switch in Settings.
          </li>
          <li>
            <b>Crash reports:</b> when something breaks, the kind of error and where in our code it happened, never what
            was on your screen or anything you typed. They follow the same usage statistics switch.
          </li>
          <li>
            <b>Your connection:</b> like every website and app, our providers see your IP address when you connect. We use it
            to keep Sovafit secure and to stop abuse (for example, limiting how many forms can be sent). Our database keeps it
            only as a scrambled code, for about two days.
          </li>
          <li>
            <b>Forms on sovafit.app:</b> if you request access, contact us or ask about gym plans, we receive your name,
            email, business and message by email. These forms are not stored in our database.
          </li>
          <li>
            <b>Support:</b> whatever you send us when you email us.
          </li>
        </ul>
        <p>
          We don’t collect your location, contacts, microphone or anything from your phone you have not chosen to share.
          The camera and photos are used only when you pick a photo to add.
        </p>
      </>
    ),
  },
  {
    id: 'apple-health',
    title: '3. Apple Health and Health Connect',
    body: (
      <>
        <p>
          If you turn it on in the app, Sovafit reads these from Apple Health (iPhone): weight, body fat, lean body mass, VO2 max, waist size, resting heart rate, heart rate variability, respiratory rate, steps and sleep. On Android it reads the same from Health Connect, except waist size, which Health Connect does not have. Nothing else, and only after you say yes.
        </p>
        <ul>
          <li>Your coach sees these values next to the ones you log yourself.</li>
          <li>
            We never use Apple Health or Health Connect data for advertising or marketing, never sell it and never send it to our usage
            statistics. Only you and your coach (and staff in your coach’s space) can see it. It is stored by the
            providers that store all Sovafit data (section 6), including our encrypted backups, and Sovafit staff see it
            only to fix a problem you ask us about.
          </li>
          <li>We never write anything to Apple Health or Health Connect.</li>
          <li>
            You can turn it off any time in the app (Settings › Connections). On your iPhone you can also remove access in Settings › Health › Data Access &amp; Devices › Sovafit. On Android, open Health Connect › App permissions › Sovafit and turn off any reading, or remove all access. Turning it off stops new
            readings; readings already brought in stay until you remove them on the app’s Apple Health or Health Connect screen or delete
            your account.
          </li>
        </ul>
        <p>
          Sovafit’s use of information received from Health Connect adheres to the{' '}
          <a href="https://support.google.com/googleplay/android-developer/answer/12991134">Health Connect Permissions policy</a>,
          including the Limited Use requirements. We use Health Connect data only to show it in your Metrics and to your coach,
          we don’t transfer it to anyone except to run Sovafit (the services in section 6), and no person reads it except your coach,
          or Sovafit staff when you ask for help, for security, or when the law requires it. We never use it to decide credit,
          lending, insurance or employment. Health readings are never sent to our usage statistics or crash reports.
        </p>
      </>
    ),
  },
  {
    id: 'why-we-use-it',
    title: '4. Why we use it',
    body: (
      <>
        <ul>
          <li>
            <b>To run Sovafit</b> for you and your coach: accounts, programs, logging, progress, messages, community,
            stickers and notifications.
          </li>
          <li>
            <b>To keep it secure</b> and stop abuse: two-step sign-in for coaches, security checks on our forms (Cloudflare
            Turnstile), limits on repeated attempts, one free trial per person, and a log of key staff actions.
          </li>
          <li>
            <b>For billing and tax</b>: subscriptions, refunds, and records Indian tax law asks us to keep.
          </li>
          <li>
            <b>To email you</b> about your account: invitations, sign-in codes and important changes.
          </li>
          <li>
            <b>To improve Sovafit</b>, using usage statistics that don’t identify you by name or email.
          </li>
          <li>
            <b>To help you</b> when you contact support, and <b>to meet the law</b> and respond to lawful requests.
          </li>
        </ul>
        <p>
          When you join, we show you this policy, and optional features such as Apple Health, Health Connect and notifications ask for
          your permission first. Some uses are allowed by law without separate consent, such as keeping tax records or using
          information you give us for the purpose you gave it. You can withdraw consent at any time (section 10); some
          features stop working without the data they need.
        </p>
      </>
    ),
  },
  {
    id: 'who-can-see-it',
    title: '5. Who can see your data',
    body: (
      <ul>
        <li>
          <b>Your coach</b> (and any staff in your coach’s space) sees your training, food, body data, Apple Health or Health Connect readings,
          form answers and messages.
        </li>
        <li>
          <b>Other clients</b> of your coach see your posts, comments and reactions in the community, with your name and
          photo, and anything you switch on for your profile card. In a group chat, the other members see your first name
          and photo, even if you never write, and the messages and reactions you send. Those messages stay in the chat after you leave it.
        </li>
        <li>
          <b>Turning Sova off for your data:</b> you can stop Sova looking up your data from then on, at any time in the app:
          Profile, then “My coach’s AI assistant may read my data”. What your coach types to Sova, or what is written in
          other people’s messages that Sova reads, can still reach Anthropic and may mention you. Your coach can still see
          your data and help you as before.
        </li>
        <li>
          <b>Sovafit staff</b> look at accounts only to fix problems or answer your requests, and we keep a log of key staff
          actions, such as opening an account in support view.
        </li>
        <li>
          <b>Service providers</b> (section 6) process data for us only to run Sovafit.
        </li>
        <li>
          <b>Authorities</b>, only when the law requires it.
        </li>
      </ul>
    ),
  },
  {
    id: 'service-providers',
    title: '6. Services we use',
    body: (
      <>
        <p>These companies process data for us, only to run Sovafit, under their own security and privacy terms:</p>
        <ul>
          <li>
            <b>Supabase</b> (on Amazon Web Services, United States): database, sign-in, file storage and server functions.
            Almost all Sovafit data is stored here.
          </li>
          <li>
            <b>Cloudflare</b> (worldwide network): runs our websites and the Turnstile security check on our forms.
          </li>
          <li>
            <b>Resend</b> (United States): sends our emails.
          </li>
          <li>
            <b>Zoho</b> (United States): our support mailbox
            (support@sovafit.app), including messages from our website forms.
          </li>
          <li>
            <b>PostHog</b> (United States): usage statistics.
          </li>
          <li>
            <b>Apple</b>: delivers notifications to your iPhone, and runs the App Store and TestFlight.
          </li>
          <li>
            <b>Google</b> (United States): delivers notifications to Android phones (Firebase Cloud Messaging) and runs Google Play, which downloads and updates the Android app.
          </li>
          <li>
            <b>Expo</b> (United States): delivers updates to the iPhone and Android app. Your phone contacts Expo to check for updates.
          </li>
          <li>
            <b>Razorpay</b> (India): takes coaches’ payments.
          </li>
          <li>
            <b>GitHub</b> (United States): stores our encrypted backups, which only we can open.
          </li>
          <li>
            <b>YouTube</b> (Google, United States): plays exercise videos a coach links to. On the coach website videos
            load from YouTube’s privacy-enhanced domain; in messages, the app and website show a YouTube preview picture
            and open YouTube when you tap it. YouTube sees your IP address and, if you play a video, may store data in your
            browser or app under Google’s privacy policy.
          </li>
          <li>
            <b>Sova, the AI assistant for coaches:</b> your coach can ask Sova, an AI assistant in Sovafit, about their
            clients. To answer, Sovafit sends what your coach types and the data needed for the question to Anthropic (the
            company behind Claude, in the United States): your name and whether you are active, when you joined and last
            trained, your workouts from the last 7 days (names, done or missed) and recent messages between you and your
            coach. Sova also uses your calorie targets, meal and workout plans and food notes to build plans for your coach.
            Anything written in your messages is included. Photos, documents, health app readings, body measurements, email
            addresses and phone numbers are not looked up by Sova. Anthropic says it does not train its models on this data by default and normally deletes it
            within 30 days; content it flags for misuse can be kept longer. Your coach’s conversations with the AI assistant can include details about you. They are saved in Sovafit so your
            coach can come back to them, and only that coach can read them. Chats linked to you are deleted when you leave your
            coach or delete your account, and every chat is deleted 90 days after its last message (backup copies expire within 12 months after
            that). A message Sova drafts is sent to you only when your coach confirms it. When your coach rates an
            answer from Sova with a thumb up or down, we keep the kind of answer, the thumb and any reason they pick, linked
            to your coach’s account. Your coach’s question is kept only if they choose to share it with Sovafit; it may
            mention you, and only Sovafit staff can read it. We delete all of this after 30 days, and at once if your coach
            deletes their account.
          </li>
        </ul>
        <p>We will update this list before we start using a new provider that processes your data.</p>
      </>
    ),
  },
  {
    id: 'what-we-never-do',
    title: '7. What we never do',
    body: (
      <ul>
        <li>We never sell your data, rent it, or share it for advertising.</li>
        <li>We don’t show ads, and we don’t track you across other companies’ apps or websites.</li>
        <li>We don’t use your data to make decisions about you that have legal effects.</li>
      </ul>
    ),
  },
  {
    id: 'where-it-is-stored',
    title: '8. Where your data is stored',
    body: (
      <p>
        Sovafit’s data is stored in the United States (Supabase on Amazon Web Services, US East), and some providers above
        work from other countries. Payment details are handled by Razorpay in India. Indian law currently allows this transfer; we
        will follow any restrictions the Government of India sets on transfers to particular countries.
      </p>
    ),
  },
  {
    id: 'how-long-we-keep-it',
    title: '9. How long we keep it',
    body: (
      <>
        <ul>
          <li>
            <b>Your account and everything in it:</b> while your account is open. Deleting it erases it from Sovafit right
            away (section 10).
          </li>
          <li>
            <b>If your coach removes you:</b> you lose access to their space, but your history stays in your coach’s records
            (as a past client) until you delete your account or your coach closes theirs.
          </li>
          <li>
            <b>Backups:</b> encrypted copies of the database and files, made every night. Nightly copies are kept for 30
            days, and one copy a month is kept for 12 months, so a deleted account, message, post or photo can remain in a backup for up
            to 12 months. One extra encrypted backup made by hand in November 2026 is kept offline by us and will be deleted by
            28 November 2027. Backups are used only
            to recover from a disaster; if we ever restore one, we erase again any account that had been deleted.
            Single messages or posts deleted after that backup was made could come back.
          </li>
          <li>
            <b>A message you delete:</b> its words, photos and reactions are erased from the chat right away, and from
            backups as they expire. The chat still shows that you deleted a message, and when it was sent. Someone who
            already had a photo open may still see it for up to an hour, and a notification already on a phone can’t be
            taken back.
          </li>
          <li>
            <b>A message you edit in a group chat:</b> the words from before the edit are kept for 30 days. Only your coach
            can read them, and only if a client in the group reports the message. In the chat with only your coach, earlier
            words are not kept.
          </li>
          <li>
            <b>A reported group message:</b> your coach has a copy of its words, from before any edit too, and of the note
            sent with the report. Both are kept while a report on the message is open and for 90 days after the last one is
            closed, even if the message is deleted. Reports closed before this rule began count from the day it began.
            After that we keep only who wrote the message, how many photos it had, who reported it, when and why, and who
            closed the report, when and how it ended. A report is erased when the person who wrote the message
            or the person who made that report deletes their account.
          </li>
          <li>
            <b>Photos in group chats:</b> 90 days, then deleted.
          </li>
          <li>
            <b>A reported community post or comment:</b> your coach gets a copy of its words. The copy stays even if the
            post or comment is removed. A report is erased when the person
            who wrote the words or the person who made that report deletes their account.
          </li>
          <li>
            <b>Usage statistics:</b> up to 12 months; erased within 30 days when you delete your account.
          </li>
          <li>
            <b>Unfinished coach sign-ups:</b> 7 days. One-time codes: 15 minutes.
          </li>
          <li>
            <b>Free-trial record:</b> a simplified form of a coach’s email address (lower case, without dots or “+” tags) and
            business name, kept after the account is deleted only to stop the same person taking a second free trial.
            Kept for 3 years.
          </li>
          <li>
            <b>Billing, invoice and transaction records:</b> up to 8 years from the payment, because Indian tax law requires us
            to keep them for six years after the yearly tax return for that year is due, even after an account is deleted. This applies only to these records; the rest of your data is handled as
            described above and is deleted when you ask or delete your account.
          </li>
          <li>
            <b>Records the law requires:</b> where Indian law requires us to keep logs or records for a set time (for
            example for security or lawful requests), we keep only what it requires, for only that time, even after an
            account is deleted.
          </li>
          <li>
            <b>Notifications waiting to be sent:</b> 30 days. <b>Scrambled connection codes</b> used for limits: about 2
            days. <b>Server logs</b> at our providers: a few days.
          </li>
          <li>
            <b>If your coach closes their space:</b> a short record (your name, the space’s name and dates) so we can tell
            you, kept until you delete your account.
          </li>
          <li>
            <b>Staff action log:</b> kept as a record. After an account is deleted it holds only that account’s random
            number, not its name or email.
          </li>
          <li>
            <b>Emails to support</b> and website form messages: 24 months, then deleted.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'deleting-your-data',
    title: '10. Deleting your data and withdrawing consent',
    body: (
      <>
        <p>
          <b>Clients:</b> Settings › Privacy &amp; delete account › Delete account erases your account and everything in it
          from Sovafit right away: workouts, meals, photos, body data, Apple Health or Health Connect readings, form answers, messages,
          community posts and stickers, and what your coach recorded about you. Your coach gets an email saying you have left.
          Copies in our usage statistics are gone within 30 days, and in our backups when they expire, within 12 months
          (section 9). If your
          coach has paused your account, you can still delete it, or email <Mail /> and we will do it for you. If you no longer
          have the app, use <a href="/delete-account">sovafit.app/delete-account</a>.
        </p>
        <p>
          <b>Coaches:</b> email <Mail /> to close your account. We cancel any subscription, then erase your account, your
          space and its content within 30 days. Your clients are told, and their own accounts stay theirs.
          Payment records and the free-trial record are kept as section 9 says.
        </p>
        <p>
          <b>Withdrawing consent:</b> you can turn off Apple Health, Health Connect or notifications at any time in the app or in your phone’s settings, turn off usage statistics with the switch in Settings, or delete your account.
          Withdrawing consent doesn’t affect what was done before.
        </p>
      </>
    ),
  },
  {
    id: 'your-rights',
    title: '11. Your rights',
    body: (
      <>
        <p>Wherever you live, you can ask us to:</p>
        <ul>
          <li>tell you what data we hold about you and how we use it, and give you a copy;</li>
          <li>correct, complete or update it;</li>
          <li>erase it;</li>
          <li>tell you who we have shared it with;</li>
          <li>
            let someone else act for you if you can’t (in India, you can nominate a person to use your rights if you die or
            become unable to).
          </li>
        </ul>
        <p>
          Email <Mail /> from your account’s email address so we know it’s you. We acknowledge requests within 48 hours and
          reply within 30 days. Using your rights is free, and we never treat you differently
          for using them.
        </p>
        <p>
          <b>In India</b>, write to our Grievance Officer first (section 17). If you are not satisfied with the answer, or hear nothing within 30 days, you can complain to the Data Protection Board of India. To nominate someone to act for you if you die or become unable to, email us their name and contact details from your account’s email address.{' '}
          <b>In the United States</b>, we don’t sell or share personal data for targeted advertising, so there is nothing
          to opt out of. If your state gives you privacy rights, use the same email address, and if we refuse a request you
          can ask us to look at it again.{' '}
          Section 11A covers consumer health data.
        </p>
        <p>
          You can ask for this policy in any of the languages listed in the Eighth Schedule to the Constitution of India.
        </p>
      </>
    ),
  },
  {
    id: 'consumer-health-data',
    title: '11A. Consumer health data (Washington and similar US laws)',
    body: (
      <>
        <p>
          This section is our Consumer Health Data Privacy Policy for the Washington My Health My Data Act and similar US
          state laws. It adds to the rest of this policy.
        </p>
        <ul>
          <li>
            <b>What we collect:</b> workouts, body measurements, InBody and other body scans (including the printout photo
            or PDF), the readings from Apple Health or Health Connect listed in section 3 if you turn it on, and injury and limitation flags and assessments your coach records.
          </li>
          <li>
            <b>Why:</b> only to run Sovafit for you and your coach: to show your progress, let your coach plan and adjust
            your training, and to keep the service secure. Not for advertising or marketing.
          </li>
          <li>
            <b>Who can see it:</b> you, your coach and staff in your coach’s workspace. Sovafit staff see it only to fix a
            problem you ask us about. Our service providers (section 6) process it for us only to run Sovafit. Other
            clients never see it.
          </li>
          <li>
            <b>No sale, no sharing:</b> we never sell consumer health data and never share it for advertising. We share it
            with no one else except where the law requires it.
          </li>
          <li>
            <b>Access and deletion:</b> you can see your data in the app and delete your account and data in the app (section
            10). You can also email <Mail /> to access, delete or withdraw consent for your consumer health data. We
            acknowledge within 48 hours and reply within 30 days. If we refuse, you can ask us to look at it again.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'security',
    title: '12. Security and data breaches',
    body: (
      <>
        <p>
          Data travels encrypted (HTTPS) and is stored encrypted by our providers. Each coach’s space is walled off from
          every other in the database itself. Coaches must use two-step sign-in. Staff access is limited and logged, and our
          backups are encrypted with a key only we hold.
        </p>
        <p>
          No system is perfectly secure. If a breach affects your personal data, we will tell you without delay, in the app
          or by email: what happened, what it means for you, what we are doing and what you can do. We report it to the
          Data Protection Board of India (in detail within 72 hours) and to CERT-In, as Indian law requires, and to
          regulators and affected people elsewhere where their law requires it. We tell affected coaches so they can
          inform their clients.
        </p>
      </>
    ),
  },
  {
    id: 'emails-and-notifications',
    title: '13. Emails and notifications',
    body: (
      <p>
        Emails about your account (invitations, sign-in codes and important notices) are part of the service.
        We send newsletters or offers only to coaches who have agreed to them, each with a one-click unsubscribe link,
        and never to clients. You can turn notifications off in the app’s settings or in iPhone
        Settings › Notifications.
      </p>
    ),
  },
  {
    id: 'cookies',
    title: '14. Cookies and similar technology',
    body: (
      <ul>
        <li>
          <b>Coach website:</b> cookies that keep you signed in and remember your two-step sign-in and your light or dark
          choice, and PostHog usage statistics stored in your browser.
        </li>
        <li>
          <b>sovafit.app:</b> no usage statistics. Cloudflare Turnstile checks on our forms that you are a person, not a
          program.
        </li>
        <li>
          <b>iPhone and Android app:</b> your sign-in is kept in your phone’s secure storage.
        </li>
        <li>
          <b>YouTube:</b> exercise videos and message previews load from YouTube (section 6). If you play a video, YouTube
          may store data in your browser or app.
        </li>
      </ul>
    ),
  },
  {
    id: 'children',
    title: '15. Children',
    body: (
      <p>
        Sovafit is for people aged 18 and over. Coaches agree not to invite anyone under 18. We don’t knowingly collect
        data from anyone younger. If we learn that someone under 18 has an account, we delete it and tell their coach. If you think a child is using
        Sovafit, email <Mail />.
      </p>
    ),
  },
  {
    id: 'changes',
    title: '16. Changes to this policy',
    body: (
      <p>
        If we change this policy, we update the date at the top and, for important changes, tell you in the app or by
        email before they take effect. If a change needs your consent, we will ask for it.
      </p>
    ),
  },
  {
    id: 'contact',
    title: '17. Contact and grievance officer',
    body: (
      <p>
        Privacy questions, requests and complaints go to our Grievance Officer: <GrievanceLine /> We acknowledge within 48
        hours and reply within one month (30 days).
      </p>
    ),
  },
];

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <LegalDoc
      site={site}
      current="privacy"
      title="Privacy Policy"
      updated={PRIVACY_LAST_UPDATED}
      lede="What Sovafit collects from coaches and their clients, why, who sees it, how long we keep it, and your rights."
      short={
        <ul>
          <li>Your coach sees your training, food, body data and messages so they can coach you.</li>
          <li>We never sell your data or show ads. Apple Health and Health Connect data is never used for ads or marketing.</li>
          <li>Usage statistics know you only by a random account number, never your name or email.</li>
          <li>Your data is stored in the United States.</li>
          <li>You can delete your account and everything in it from the app at any time.</li>
        </ul>
      }
      sections={SECTIONS}
    />
  );
}

import type { Metadata } from 'next';
import { GrievanceLine, LegalDoc, Mail, SellerBlock, Who, type LegalSection } from '@/components/site/legal-doc';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit terms of service' },
  description: 'Sovafit terms of service.',
};

// Facts come from the code and the billing spec
// (docs/superpowers/specs/2026-11-29-coach-billing-design.md).

const SECTIONS: LegalSection[] = [
  {
    id: 'about-these-terms',
    title: '1. About these terms',
    body: (
      <>
        <p>
          Sovafit is run by <SellerBlock />
        </p>
        <p>
          These terms are an agreement between you and us. They cover the Sovafit coach website, the Sovafit iPhone and Android app
          and sovafit.app (together, “Sovafit”). Our <a href="/privacy">Privacy Policy</a> and{' '}
          <a href="/refund">Refund and Cancellation Policy</a> are part of these terms.
        </p>
        <p>
          By creating an account or using Sovafit you agree to these terms. If you don’t agree, please don’t use Sovafit.
        </p>
      </>
    ),
  },
  {
    id: 'what-sovafit-is',
    title: '2. What Sovafit is',
    body: (
      <>
        <p>
          Sovafit is software for coaches. Coaches (personal trainers, coaches and studios) use the website to build
          workouts and programs, log in-person sessions, record assessments and body scans, follow progress, set food
          targets, message clients and run a private community.
        </p>
        <p>
          Clients use the iPhone and Android app, by invitation from their coach, to see their plan, log workouts, food and body data,
          message their coach, join their coach’s community and collect stickers.
        </p>
        <p>
          Sovafit is a tool. We don’t coach anyone ourselves, and we are not part of the arrangement between a coach and
          their clients.
        </p>
        <p>
          <b>Delivery.</b> Sovafit is a digital service. Nothing is shipped: access starts right after sign-up or approval.
        </p>
      </>
    ),
  },
  {
    id: 'who-can-use-sovafit',
    title: '3. Who can use Sovafit',
    body: (
      <ul>
        <li>
          You must be at least <b>18</b>.
        </li>
        <li>
          <b>Coaches</b> sign up on sovafit.app and use Sovafit for their coaching business. If you sign up for a business,
          you confirm you may agree to these terms for it.
        </li>
        <li>
          <b>Clients</b> join only by invitation from a coach. Your account is linked to that coach’s space in Sovafit.
        </li>
        <li>
          Give accurate details, keep your password and two-step sign-in to yourself, and tell us at <Mail /> straight
          away if you think someone else has used your account. You are responsible for what happens in your account.
        </li>
      </ul>
    ),
  },
  {
    id: 'coaches-and-client-data',
    title: '4. Coaches and their clients’ data',
    body: (
      <>
        <p>
          When a coach uses Sovafit, the coach decides what to record about their clients and why: workouts, body
          measurements, injuries and limitations, assessments, notes, food, forms and messages. In the words of India’s
          Digital Personal Data Protection Act, 2023, the coach is the <b>data fiduciary</b> for that coaching data and
          Sovafit is the coach’s <b>data processor</b>: we store and process it for the coach, to run Sovafit. Sovafit is
          itself responsible for the data we use for our own purposes, such as accounts, sign-in security, billing and
          usage statistics (see the Privacy Policy).
        </p>
        <h3>If you are a coach, you agree to:</h3>
        <ul>
          <li>
            tell your clients that you use Sovafit and what you record, and get their consent where the law needs it,
            especially for health information such as injuries, body measurements and assessments;
          </li>
          <li>record only what you need to coach them, and nothing about people who have not agreed to it;</li>
          <li>
            answer your clients’ requests about their data (we help: clients can see and delete their own data in the app,
            and we answer requests sent to us);
          </li>
          <li>make sure any staff you add to your space follow these terms; you are responsible for what they do;</li>
          <li>not invite anyone under 18: Sovafit isn’t built for children;</li>
          <li>
            remember that private notes are hidden in the client’s app but are still your client’s personal data: write
            them as if your client could ask for a copy, because they can.
          </li>
        </ul>
        <h3>For coaches’ client data, we agree to:</h3>
        <ul>
          <li>
            process it only on your instructions as set out in these terms, to provide Sovafit to you and your clients, as
            described in the Privacy Policy;
          </li>
          <li>keep it secure and let only Sovafit staff who need it see it, to fix problems, with key actions logged;</li>
          <li>
            use only the service providers listed in the Privacy Policy, and update that list before adding a new one;
          </li>
          <li>
            keep your chats with Sova, the AI assistant, private: Each of your assistant chats is deleted 90 days after
            its last message. Only you can see them. Sovafit staff don’t read them. You can delete one chat or all of them at any time;
          </li>
          <li>tell you without undue delay if a security breach affects your clients’ data;</li>
          <li>help you respond to your clients’ requests, and delete the data as the Privacy Policy describes;</li>
          <li>give you a copy of your clients’ data in a common format if you ask before your account closes.</li>
        </ul>
        <p>
          <b>Please note:</b> if a client deletes their Sovafit account, everything about them is erased, including the
          notes, logs, assessments and other records you hold about them in Sovafit. If you must keep records (for example
          for your own insurance or legal reasons), keep your own copy outside Sovafit.
        </p>
      </>
    ),
  },
  {
    id: 'plans-trial-and-payment',
    title: '5. Plans, the free trial and payment (coaches)',
    body: (
      <>
        <p>Clients never pay for Sovafit, and the iPhone and Android app has no purchases. Coaches choose a plan:</p>
        <ul>
          <li>
            <b>Free</b>: up to 5 active clients.
          </li>
          <li>
            <b>Solo</b>: up to 15 active clients, US$29 or ₹1,499 a month.
          </li>
          <li>
            <b>Pro</b>: up to 30 active clients, US$39 or ₹1,999 a month.
          </li>
          <li>
            <b>Studio</b>: up to 50 active clients, US$49 or ₹2,499 a month.
          </li>
          <li>
            <b>More than 50 clients</b>: contact us for a price.
          </li>
        </ul>
        <p>
          Every coach plan includes every coaching feature; plans differ by client limit. Yearly plans cost 10 times the
          monthly price (two months free). We may change the Free plan’s terms with 30 days’ notice. The prices on our{' '}
          <a href="/pricing">pricing page</a> at the time you pay are the ones that apply.
        </p>
        <h3>Rupees or dollars</h3>
        <p>
          Coaches in India pay in rupees and everyone else pays in US dollars. We work out which from where you sign up,
          and check it against how you pay. If they don’t match (for example a rupee plan paid with a card from outside
          India), we may move your account to the right currency: your current plan then ends at the end of the period you
          have paid for, and you choose a plan again in the right currency.
        </p>
        <h3>The free trial</h3>
        <ul>
          <li>30 days, every feature, up to 15 active clients, no card needed. Nothing is charged when it ends.</li>
          <li>
            One free trial per person. To make sure of this we keep a simplified form of your email address, even after
            your account is deleted (see the Privacy Policy).
          </li>
          <li>When the trial ends you move to the Free plan, unless you have chosen a paid plan.</li>
          <li>
            If you choose Solo during the trial, your first payment is taken on the day the trial would have ended. If you
            choose Pro or Studio during the trial, you pay straight away and your paid period starts that day.
          </li>
        </ul>
        <h3>Paying</h3>
        <ul>
          <li>
            Payments are handled by Razorpay (cards, and UPI AutoPay in India). We never see or store your full card
            number.
          </li>
          <li>
            Paid plans renew automatically at the start of each month or year until you cancel. By subscribing you allow
            us, through Razorpay, to take each renewal payment. Your bank may send you a notice before each payment.
          </li>
          <li>
            Rupee prices are the amount you pay, including any GST that applies. Email us if you need a receipt for a payment. Dollar prices are
            for coaches outside India, and we add no Indian GST to them. Dollar
            prices do not include any sales tax, VAT or similar tax of your country; if one applies you are responsible
            for it, unless the law makes us collect it, in which case we will tell you before you pay.
          </li>
          <li>
            If a payment fails, Razorpay tries again. If it still hasn’t worked when Razorpay stops
            trying, your plan ends and the Free plan’s limits apply. Nothing is deleted.
          </li>
          <li>
            We may change prices. We will email you at least 30 days before a new price applies to you; it starts from your
            next renewal after that, and you can cancel before then.
          </li>
          <li>
            Offers such as early-coach price locks, referral rewards and promo codes follow the conditions we publish with
            them. We may cancel an offer that is being misused.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'client-limits',
    title: '6. Client limits and paused clients',
    body: (
      <>
        <p>
          Each plan has a hard limit. Active clients and invites not yet accepted both count towards it, and you can’t send
          an invite that would go over it.
        </p>
        <p>
          If you end up with more active clients than your plan allows (your trial ends, you move to a smaller plan, a
          payment fails or is refunded or disputed), you choose which clients stay active. If you don’t choose, the clients
          who were most recently active stay active. The others are <b>paused</b>:
        </p>
        <ul>
          <li>
            A paused client can’t use the app. After signing in they see a message asking them to contact their coach.
          </li>
          <li>
            You can’t change a paused client’s programming or message them, but you can still see their history and remove
            them.
          </li>
          <li>
            Nothing is deleted. When the client is active again, everything is back as it was. A paused client can still
            delete their account.
          </li>
          <li>
            After your first choice, you can change which clients are active once every 30 days. Upgrading makes paused
            clients active straight away.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'cancelling-and-refunds',
    title: '7. Cancelling and refunds',
    body: (
      <p>
        You can cancel any time by emailing <Mail />. You keep your plan until the end of the period you have paid
        for, then move to the Free plan. We don’t refund part of a month or year, except where the law requires it or as
        our <a href="/refund">Refund and Cancellation Policy</a> says (for example if we charged you by mistake, or if you
        ask within 7 days of a yearly payment).
      </p>
    ),
  },
  {
    id: 'acceptable-use',
    title: '8. Acceptable use',
    body: (
      <>
        <p>Be respectful. When you use Sovafit, including messages and the community, you must not post or share anything that:</p>
        <ul>
          <li>is hateful, harassing, threatening, obscene, pornographic, sexual, violent, defamatory, or insulting on grounds of gender, race or ethnicity;</li>
          <li>is harmful to children, invades anyone’s privacy (including bodily privacy), or shows someone’s private information or photos without permission;</li>
          <li>infringes copyright, trademark, patent or other rights;</li>
          <li>pretends to be someone else, or is knowingly false or misleading, including fake or altered images, audio or video of real people;</li>
          <li>promotes gambling, money laundering or anything illegal, or breaks any law in force;</li>
          <li>threatens the unity, security or sovereignty of India, friendly relations with other countries or public order, or incites an offence;</li>
          <li>contains viruses or other harmful code, or is spam or advertising.</li>
        </ul>
        <p>
          You also must not try to break into, probe, overload, copy (scrape) or take apart Sovafit, get around its limits
          (for example by making extra accounts for more free trials or seats), or resell it.
        </p>
        <p>
          Coaches can remove posts in their community. If you break these rules we may remove or block the content and
          suspend or close your account straight away. Posting unlawful content can also make you liable to penalties
          under the Information Technology Act, 2000 and other laws, and where the law requires it we report offences to
          the authorities. You can report a post in the app or email <Mail />. We act on reports and lawful orders as Indian law
          requires.
        </p>
      </>
    ),
  },
  {
    id: 'not-medical-advice',
    title: '9. Not medical advice',
    body: (
      <p>
        Sovafit is not a medical device and does not diagnose, treat, cure or prevent any medical condition. It does not
        give medical, nutrition or physiotherapy advice. Workouts, food targets and advice in Sovafit come from your
        coach, who is independent of us and responsible for them. We do not check coaches’ qualifications, insurance or
        the plans they write. Health questionnaires and injury notes in Sovafit help your coach plan; they are not a
        medical assessment. Talk to a doctor before starting or changing a training or eating plan, especially if you are
        pregnant, have an injury, a heart, blood-pressure or other health condition, or take medication. Stop and get
        medical help if you feel pain, dizziness, chest discomfort or shortness of breath. Numbers from body scans,
        Apple Health, Health Connect and other devices are estimates and can be wrong; never use them for medical
        decisions. Exercise carries a risk of injury, which you accept by training. In an emergency, call your local
        emergency number.
      </p>
    ),
  },
  {
    id: 'content-and-ownership',
    title: '10. Content and who owns it',
    body: (
      <ul>
        <li>
          <b>Ours:</b> the Sovafit software, design, name, owl logo, stickers and exercise drawings belong to us. We give you
          a personal, non-transferable right to use Sovafit as these terms allow, which ends when your account closes.
        </li>
        <li>
          <b>Coaches’:</b> workouts, programs, forms, meal ideas, notes, exercise photos and other material a coach creates
          belong to that coach. Clients may use them for their own training but not copy or share them elsewhere.
        </li>
        <li>
          <b>Yours:</b> what you post, log or upload stays yours. You let us store, copy, process and show it to the people
          it is meant for (such as your coach or your community), only to run Sovafit. This ends when you delete it, apart
          from copies in our backups for the time the Privacy Policy states.
        </li>
        <li>
          <b>Ideas:</b> if you send us suggestions, we may use them without owing you anything.
        </li>
        <li>
          If you think something in Sovafit infringes your rights, email <Mail />.
        </li>
      </ul>
    ),
  },
  {
    id: 'availability-and-changes',
    title: '11. Availability and changes to Sovafit',
    body: (
      <p>
        We work hard to keep Sovafit running, but we can’t promise it will always be available or free of mistakes. We
        sometimes need maintenance, and we change and improve features. The iPhone and Android app can download updates in the
        background. If we remove a major paid feature or close Sovafit, we will tell coaches at least 30 days ahead and
        refund the unused part of any period already paid for.
      </p>
    ),
  },
  {
    id: 'closing-an-account',
    title: '12. Closing an account',
    body: (
      <>
        <p>
          <b>Clients</b> can delete their account in the app at any time: Settings › Privacy &amp; delete account. You can
          also email <Mail />.
        </p>
        <p>
          <b>Coaches</b> can close their account by emailing <Mail />. We cancel any subscription first, then close the
          account within 30 days. Your clients are told, and their own accounts stay theirs to keep or delete.
        </p>
        <p>
          <b>We</b> may suspend or close an account that breaks these terms, puts others at risk, or where the law requires
          it. Where it is reasonable, we will warn you first and explain why. The Privacy Policy explains what happens to the
          data.
        </p>
      </>
    ),
  },
  {
    id: 'disclaimers-and-liability',
    title: '13. Disclaimers and liability',
    body: (
      <>
        <p>
          Sovafit is provided “as is” and “as available”, as far as the law allows. As far as the law allows, we are not
          liable for indirect or consequential losses, such as lost profits, lost business or lost data that could have been
          kept by keeping your own copy.
        </p>
        <p>
          Our total liability to you for any claim about Sovafit is limited to the fees you paid us in the 12 months
          before the claim, or ₹5,000 (US$100 if you pay in dollars) if that is more. This limit does not reduce any refund
          you are owed under the Refund and Cancellation Policy.
        </p>
        <p>
          Nothing in these terms limits liability for fraud, for death or personal injury caused by negligence, or anything
          else the law does not allow us to limit, and nothing takes away your rights under the Consumer Protection Act,
          2019 or other consumer laws that apply to you.
        </p>
        <p>
          <b>Coaches</b> are responsible for their coaching and for having the right to record their clients’ data. If a
          claim is made against us because a coach broke these terms or the law, the coach will cover our reasonable costs
          of that claim.
        </p>
      </>
    ),
  },
  {
    id: 'law-and-disputes',
    title: '14. Law and disputes',
    body: (
      <p>
        These terms are governed by the laws of India. If something goes wrong, please contact us first (section 17): most
        problems are solved quickly that way. Otherwise the courts at <Who field="courtsCity" />, India decide disputes, but you keep
        any right you have as a consumer to bring a claim where you live. If you are a business outside India, you agree
        to these courts.
      </p>
    ),
  },
  {
    id: 'changes-to-these-terms',
    title: '15. Changes to these terms',
    body: (
      <p>
        If we change these terms, we update the date at the top of this page and, for important changes, tell you in the
        app or by email before the change takes effect. If you keep using Sovafit after that, the new terms apply. If you
        don’t agree, you can close your account (and cancel any subscription) before then.
      </p>
    ),
  },
  {
    id: 'apple',
    title: '16. The iPhone and Android app, Apple and Google',
    body: (
      <>
        <p>If you use the Sovafit iPhone and Android app, these terms are between you and us, not Apple or Google, and we are responsible for the app and its support. If you use the iPhone app, also:</p>
        <ul>
          <li>
            we, not Apple, are responsible for the app, its support and any claims about it (such as product liability,
            legal compliance or intellectual property claims);
          </li>
          <li>Apple has no duty to provide maintenance or support for the app, and no warranty obligation for it;</li>
          <li>
            you confirm you are not in a country under a US government embargo and not on a US government list of
            prohibited or restricted parties;
          </li>
          <li>Apple and its subsidiaries are third-party beneficiaries of these terms and may enforce them against you.</li>
        </ul>
        <p>Where these terms say nothing, Apple’s standard licence for App Store apps applies.</p>
      </>
    ),
  },
  {
    id: 'contact-and-grievances',
    title: '17. Contact and grievance officer',
    body: (
      <>
        <p>
          Questions or complaints about Sovafit, these terms or content in Sovafit go to our Grievance Officer:{' '}
          <GrievanceLine />
        </p>
        <p>We acknowledge every complaint within 48 hours and resolve it within one month (30 days).</p>
        <p>
          Complaints about content in messages or the community: we acknowledge within 24 hours and resolve within 7 days.
          A request to remove unlawful content is acted on within 36 hours. If a post shows someone’s private or intimate
          images, or a fake or altered image of them, we remove it within 2 hours of being told. We act on a court or
          government order within 3 hours of receiving it.
        </p>
      </>
    ),
  },
];

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <LegalDoc
      site={site}
      current="terms"
      title="Terms of Service"
      updated="1 January 2027"
      lede="The agreement between you and Sovafit: for coaches who use the website and clients who use the iPhone and Android app."
      short={
        <ul>
          <li>Sovafit is a tool for coaches and their clients. Coaches pay; clients never do.</li>
          <li>Coaches are responsible for the client data they record; we look after it for them.</li>
          <li>Cancel any time: you keep your plan until the end of the paid period.</li>
          <li>Be kind in the community, train safely, and ask a doctor about anything medical.</li>
          <li>You can delete your account whenever you like.</li>
        </ul>
      }
      sections={SECTIONS}
    />
  );
}

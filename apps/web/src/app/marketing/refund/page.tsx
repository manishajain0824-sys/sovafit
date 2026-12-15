import type { Metadata } from 'next';
import { GrievanceLine, LegalDoc, Mail, SellerValue, Who, type LegalSection } from '@/components/site/legal-doc';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Sovafit refund and cancellation policy (draft)' },
  description: 'Sovafit refund and cancellation policy (draft).',
};

// Draft for the owner's review (Razorpay asks for this page). Rules from the billing spec and the owner's decisions;
// blanks in [BRACKETS] are decisions, including the optional 7-day yearly refund from the spec (section 11).

const SECTIONS: LegalSection[] = [
  {
    id: 'who-this-is-for',
    title: '1. Who this policy is for',
    body: (
      <p>
        Coaches who pay for a Sovafit plan. Clients never pay for Sovafit, and the iPhone and Android app has no purchases. This
        policy is part of our <a href="/terms">Terms of Service</a>. Sovafit is an online service. Nothing is shipped: your
        plan starts as soon as your payment is confirmed.
      </p>
    ),
  },
  {
    id: 'free-trial',
    title: '2. The free trial',
    body: (
      <p>
        The 30-day trial needs no card, so nothing is charged when it ends and there is nothing to refund. When it ends you
        move to the Free plan (up to 5 active clients) unless you have chosen a paid plan.
      </p>
    ),
  },
  {
    id: 'cancelling',
    title: '3. Cancelling',
    body: (
      <ul>
        <li>
          Cancel any time in Settings › Subscription on the coach website, or email <Mail />. There is no cancellation fee.
        </li>
        <li>
          Cancelling stops future renewals. You keep your plan until the end of the month or year you have paid for, then
          move to the Free plan.
        </li>
        <li>You can undo a cancellation before the paid period ends.</li>
        <li>
          On the Free plan, if you have more than 5 active clients you choose who stays active; the others are paused.
          Nothing is deleted.
        </li>
        <li>Closing your Sovafit account cancels your subscription first.</li>
      </ul>
    ),
  },
  {
    id: 'refunds',
    title: '4. Refunds',
    body: (
      <>
        <p>
          We don’t refund part of a month or year that has already started, or time you didn’t use. We do refund in full:
        </p>
        <ul>
          <li>a payment we took by mistake, such as a double charge or a charge after you cancelled;</li>
          <li>
            the unused part of a period you paid for, if we close Sovafit or remove a major paid feature (we tell you at
            least 30 days ahead);
          </li>
          <li>any other case where the law requires a refund.</li>
        </ul>
        <p>
          <b>Yearly plans:</b> if you change your mind, tell us within 7 days of a yearly payment and we will refund the
          unused part of the year (pro rata, by days).
        </p>
      </>
    ),
  },
  {
    id: 'changing-plans',
    title: '5. Changing plans',
    body: (
      <ul>
        <li>
          <b>Upgrading:</b> the higher client limit starts as soon as the payment for the new plan is confirmed. Any unused
          part of your old plan is credited or refunded; we show you the amount before you confirm.
        </li>
        <li>
          <b>Downgrading:</b> takes effect at the end of your paid period, with no refund for the current period. We warn
          you beforehand how many clients will be paused. Nothing is deleted.
        </li>
      </ul>
    ),
  },
  {
    id: 'failed-payments-and-disputes',
    title: '6. Failed payments and disputes',
    body: (
      <>
        <p>
          If a renewal payment fails, Razorpay tries again and we email you. If it still hasn’t worked when Razorpay stops
          trying, your plan ends and the Free plan’s limits apply. Nothing is deleted, and you can choose a plan again at
          any time.
        </p>
        <p>
          If you think a charge is wrong, please email us first: we can usually fix it faster than your bank. If you dispute
          a payment with your bank, your plan moves to the Free plan’s limits while the dispute is open. If the dispute is decided in our favour or you withdraw it, your plan is restored for the rest of the paid period.
        </p>
      </>
    ),
  },
  {
    id: 'how-refunds-are-paid',
    title: '7. How refunds are paid',
    body: (
      <ul>
        <li>Refunds go back to the card or UPI account you paid with, through Razorpay, in the currency you paid.</li>
        <li>
          We start an approved refund within 5 working days. Your bank usually takes another 5 to 10 working
          days to show it.
        </li>
        <li>
          For rupee payments, the refund includes the GST you paid and we send you a GST credit note. Dollar payments carry no Indian GST, so there is none to refund.
        </li>
        <li>We can’t refund fees your own bank charged you, or changes in exchange rates.</li>
      </ul>
    ),
  },
  {
    id: 'how-to-ask',
    title: '8. How to ask for a refund or complain',
    body: (
      <>
        <p>
          Email <Mail /> with your account email, the payment date and amount, and the Razorpay payment ID from your
          receipt. We acknowledge within 48 hours and decide within 30 days.
        </p>
        <p>
          If you are not happy with the answer, write to our Grievance Officer: <GrievanceLine />
        </p>
      </>
    ),
  },
  {
    id: 'seller-details',
    title: '9. Who you are paying',
    body: (
      <ul>
        <li>
          <b>Seller:</b> <SellerValue field="legalName" />, a sole proprietor trading as <Who field="name" />
        </li>
        <li>
          <b>Address:</b> <SellerValue field="address" />
        </li>
        <li>
          <b>Phone:</b> <SellerValue field="phone" /> (Monday to Friday, 10:00 to 18:00 IST)
        </li>
        <li>
          <b>Email:</b> <Mail />
        </li>
        <li>
          <b>GSTIN:</b> <SellerValue field="gstin" />
        </li>
        <li>
          <b>Payments processed by:</b> Razorpay
        </li>
      </ul>
    ),
  },
];

export default async function Page({ searchParams }: SitePageProps) {
  const site = await loadSite(searchParams);
  return (
    <LegalDoc
      site={site}
      current="refund"
      title="Refund and Cancellation Policy"
      lede="How cancelling works for coaches’ plans, and when we give refunds."
      short={
        <ul>
          <li>The free trial needs no card, so it never charges you.</li>
          <li>Cancel any time: you keep your plan until the end of the period you paid for.</li>
          <li>No refunds for part of a month or year, except mistakes, yearly plans within 7 days, and where the law requires it.</li>
          <li>Refunds go back to how you paid.</li>
        </ul>
      }
      sections={SECTIONS}
    />
  );
}

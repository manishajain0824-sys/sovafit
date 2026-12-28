import type { Metadata } from 'next';
import { LegalDoc, Mail, type LegalSection } from '@/components/site/legal-doc';
import { loadSite, type SitePageProps } from '@/components/site/site';

export const metadata: Metadata = {
  title: { absolute: 'Delete your Sovafit account' },
  description: 'How to delete your Sovafit account and the data in it, with or without the app.',
};

// The public web link Google Play asks for (Play Console › Data safety › account deletion): it names the app, works for
// someone who has uninstalled it, and says what is kept. Keep it in step with Privacy sections 9 and 10.
const SECTIONS: LegalSection[] = [
  {
    id: 'in-the-app',
    title: 'In the app',
    body: (
      <p>
        <b>Clients:</b> open Sovafit, then Settings › Privacy &amp; delete account › Delete account. Your account and
        everything in it is erased from Sovafit right away.
      </p>
    ),
  },
  {
    id: 'without-the-app',
    title: 'Without the app',
    body: (
      <p>
        <b>Coaches</b> (and anyone without the app): email <Mail /> from your account’s email address with the subject
        “Delete my account”. We cancel any subscription first, then delete your account and your space within 30 days.
      </p>
    ),
  },
  {
    id: 'what-is-deleted',
    title: 'What is deleted and what is kept',
    body: (
      <ul>
        <li>
          Deleted: your profile, workouts, meals, photos, body and health data (including Apple Health and Health Connect
          readings), form answers, messages and community posts.
        </li>
        <li>
          Copies in our usage statistics are gone within 30 days, and in our encrypted backups when they expire, within 12
          months.
        </li>
        <li>
          Kept after deletion: a coach’s billing and invoice records (up to 8 years, as tax law requires); the coach
          free-trial record (3 years); emails to support (24 months); the staff action log, which then holds only a random
          account number; and any records Indian law requires us to keep, for only as long as it requires. Full list: section
          9 of the <a href="/privacy">Privacy Policy</a>.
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
      current="privacy"
      title="Delete your Sovafit account"
      updated="20 December 2026"
      lede="How to delete your Sovafit account and the data in it, in the iPhone and Android app or without it."
      short={
        <ul>
          <li>In the app: Settings › Privacy &amp; delete account › Delete account.</li>
          <li>Without the app: email support@sovafit.app from your account’s email address.</li>
        </ul>
      }
      sections={SECTIONS}
    />
  );
}

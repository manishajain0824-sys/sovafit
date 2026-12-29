import { CoachAvatar } from '@/components/coach-avatar';
import { ButtonLink, Card, MountainPage, PageHeader } from '@/components/ui';
import { coachAvatarUrl } from '@/lib/avatar-url';
import { requireCoach } from '@/lib/auth';
import { loadSecurityRow } from '@/lib/coach-security/server';
import { recoveryCodesLeft } from '@/lib/coach-security/store';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadShareUsage } from '@/lib/privacy-prefs';
import { cookies } from 'next/headers';
import { parseAppearance } from '@caltracker/design-tokens';
import { isInternalEmail, parseInternalEmails } from '@caltracker/shared';
import { LIGHT_REFRESH_EVERYONE, lightRefreshOn } from '@/lib/light-refresh';
import { THEME_COOKIE, defaultAppearance } from '@/lib/theme';
import { AppearanceCard } from './appearance-card';
import { AvatarPicker } from './avatar-picker';
import { PasswordForm } from './password-form';
import { PrivacyCard } from './privacy-card';
import { SecurityCard, type SecurityCardData } from './security-card';
import { ProfileForm } from './profile-form';
import { SignOut } from './sign-out';
import styles from './profile.module.css';
import { NotificationBell } from '@/app/(coach)/notifications/bell';

export const metadata = { title: 'Profile' };

const addedLabel = (iso: string) => `Added ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;

/** SEC3: what the Sign-in security card shows. The coach's own rows (RLS); the code count through the store. */
async function loadSecurityCard(userId: string, email: string): Promise<SecurityCardData> {
  const supabase = await createServerSupabase();
  const row = await loadSecurityRow(supabase, userId);
  const [passkeys, devices, codesLeft] = await Promise.all([
    supabase.from('coach_passkeys').select('passkey_id, friendly_name, created_at').eq('user_id', userId).order('created_at'),
    supabase
      .from('coach_trusted_devices')
      .select('id', { count: 'exact' })
      .limit(1)
      .eq('user_id', userId)
      .eq('device_epoch', row?.device_epoch ?? 0)
      .gt('expires_at', new Date().toISOString()),
    recoveryCodesLeft(userId),
  ]);
  if (passkeys.error) throw new Error(`Could not load passkeys: ${passkeys.error.message}`);
  if (devices.error) throw new Error(`Could not load trusted devices: ${devices.error.message}`);
  return {
    email,
    passkeys: passkeys.data.map((p) => ({ id: p.passkey_id, name: p.friendly_name || 'Passkey', addedLabel: addedLabel(p.created_at) })),
    authenticator: Boolean(row?.totp_factor_id),
    codesLeft,
    trustedDevices: devices.count ?? 0,
  };
}

export default async function ProfilePage() {
  const coach = await requireCoach();
  const [avatarUrl, security, shareUsage] = await Promise.all([
    coachAvatarUrl(),
    loadSecurityCard(coach.userId, coach.email),
    createServerSupabase().then((s) => loadShareUsage(s, coach.userId)),
  ]);
  const fullName = `${coach.firstName} ${coach.lastName}`.trim() || coach.email;
  // The default appearance follows the light refresh's switch (lib/light-refresh.ts): Match my device while it is on.
  const refresh = lightRefreshOn({ everyone: LIGHT_REFRESH_EVERYONE, internal: isInternalEmail(coach.email, parseInternalEmails(process.env.ANALYTICS_INTERNAL_EMAILS)) });
  const fallback = defaultAppearance(refresh);
  const appearance = parseAppearance((await cookies()).get(THEME_COOKIE)?.value, fallback);

  return (
    <MountainPage>
    <div className={styles.page}>
      <PageHeader title="Profile" action={<NotificationBell placement="phone" />} subtitle="Your clients see your photo, name, business and bio in the app." />

      <Card className={styles.card}>
        <h2 className={styles.sectionHeading}>Photo</h2>
        <AvatarPicker
          hasPhoto={avatarUrl !== null}
          preview={<CoachAvatar url={avatarUrl} name={fullName} seed={coach.userId} size="large" />}
        />
      </Card>

      <AppearanceCard initial={appearance} fallback={fallback} />

      <Card className={styles.card}>
        <h2 className={styles.sectionHeading}>Automations</h2>
        <p className={styles.caption}>Reminders and friendly nudges that go out to your clients by themselves. All off until you switch them on.</p>
        <div className={styles.actions}>
          <ButtonLink href="/automations" variant="secondary" phSafe>
            Open Automations
          </ButtonLink>
        </div>
      </Card>

      <Card className={styles.card}>
        <h2 className={styles.sectionHeading}>Your details</h2>
        <ProfileForm
          email={coach.email}
          initial={{
            firstName: coach.firstName,
            lastName: coach.lastName,
            businessName: coach.workspaceName,
            bio: coach.bio,
            units: coach.units,
            distanceUnit: coach.distanceUnit,
          }}
        />
      </Card>

      <Card className={styles.card}>
        <h2 className={styles.sectionHeading}>Change password</h2>
        <PasswordForm />
      </Card>

      <SecurityCard data={security} userId={coach.userId} />

      <PrivacyCard initialShareUsage={shareUsage} />

      <div className={styles.signOutRow}>
        <SignOut userId={coach.userId} />
      </div>
    </div>
    </MountainPage>
  );
}

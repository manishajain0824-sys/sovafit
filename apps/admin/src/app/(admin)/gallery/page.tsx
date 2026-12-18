import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BarChart, Card, Grid, LinkRow, NotBuilt, Note, SampleBadge, ScreenHeader, Skeleton, StatusPill, Tile } from '@/components/ds';
import { DangerDemo } from '@/components/ds/danger-demo';
import { ThemeSwitch } from '@/components/ds/theme-switch';
import { requireAdmin } from '@/lib/admin';
import { isProductionEnv } from '@/lib/roles';
import { currentTheme } from '@/lib/theme-server';

export const metadata: Metadata = { title: 'Component gallery' };

/** Every design-system piece with made-up values, for review in both themes. No data calls; not in the menu. */
export default async function GalleryPage() {
  // A design reference with made-up values: never shown in production.
  if (isProductionEnv(process.env.NEXT_PUBLIC_APP_ENV)) notFound();
  await requireAdmin('owner');
  return (
    <>
      <ScreenHeader title="Component gallery" subtitle="Sample data. Nothing here is real." />
      <ThemeSwitch initial={await currentTheme()} />
      <Card title="Hero card" hero>
        <StatusPill tone="good">Healthy</StatusPill>
        <Note>One per screen: the thing to read first.</Note>
      </Card>
      <Grid>
        <Tile label="Coaches" value="4" note="3 active this week, 1 quiet" />
        <Tile label="Money" value="Not live yet" note="Billing is not switched on" />
        <Tile label="A long number" value="₹12,34,567" note="Indian grouping, wraps when text is large" />
      </Grid>
      <Card title="Status pills">
        <StatusPill>Neutral</StatusPill>
        <StatusPill tone="good">Checks passed</StatusPill>
        <StatusPill tone="watch">Watch</StatusPill>
        <StatusPill tone="problem">Problem</StatusPill>
      </Card>
      <Card title="Chart">
        <BarChart title="Sample workouts" points={[{ label: 'Mon', value: 4 }, { label: 'Tue', value: 7 }, { label: 'Wed', value: 2 }, { label: 'Thu', value: 9 }]} />
      </Card>
      <DangerDemo />
      <Card title="Empty list">
        <Note>No invites waiting. New ones appear here when a coach invites a client.</Note>
      </Card>
      <Card title="Something went wrong">
        <StatusPill tone="problem">Could not load</StatusPill>
        <Note>Check your connection, then try again.</Note>
        <LinkRow links={[{ href: '/gallery?retry=1', label: 'Try again' }]} />
      </Card>
      <SampleBadge />
      <Card title="Not built yet and loading">
        <NotBuilt title="Promo codes">This arrives in a later step.</NotBuilt>
        <Skeleton />
        <LinkRow links={[{ href: '/gallery', label: 'A link button' }]} />
      </Card>
    </>
  );
}

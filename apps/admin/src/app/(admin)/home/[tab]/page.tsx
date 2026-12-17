import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { LinkRow, ScreenHeader } from '@/components/ds';
import { BusinessHome } from '@/components/homes/business-home';
import { BillingHome, ContentHome, GrowthHome, HealthHome, SupportHome } from '@/components/homes/simple-homes';
import { requireAdmin } from '@/lib/admin';
import { menuFor, parseTab } from '@/lib/nav';

type Params = { params: Promise<{ tab: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const id = parseTab((await params).tab);
  return { title: id ? `${id[0]!.toUpperCase()}${id.slice(1)} home` : 'Home' };
}

export default async function HomePage({ params }: Params) {
  const admin = await requireAdmin();
  const id = parseTab((await params).tab);
  if (!id) notFound();
  const group = menuFor(admin.role).find((g) => g.tab.id === id);
  if (!group) redirect('/not-authorised?reason=role');
  const { tab, links } = group;
  const home = {
    business: <BusinessHome role={admin.role} />,
    support: <SupportHome />,
    billing: <BillingHome role={admin.role} />,
    content: <ContentHome />,
    health: <HealthHome role={admin.role} />,
    growth: <GrowthHome />,
  }[id];
  return (
    <>
      <ScreenHeader title={tab.label} subtitle="Home" />
      {home}
      {/* The same pages as this tab's menu group: the tablet rail shows tabs only. */}
      {links.length > 0 ? <LinkRow links={links} /> : null}
    </>
  );
}

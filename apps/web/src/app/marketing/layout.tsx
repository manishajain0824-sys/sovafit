import type { Metadata } from 'next';
import { siteEnv } from '@/lib/marketing/gate';

// The public site (sovafit.app). Reached only through the proxy's rewrite on the root domain (lib/marketing/gate.ts);
// a direct /marketing/… request is a 404 on every host. Until the site is public its pages ask not to be indexed
// (here, and the proxy's X-Robots-Tag header).
export function generateMetadata(): Metadata {
  return siteEnv().isPublic ? {} : { robots: { index: false, follow: false } };
}

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

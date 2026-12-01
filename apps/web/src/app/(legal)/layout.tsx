import { LegalNav } from './legal-nav';
import styles from './legal.module.css';

// Built once at build time (no cookies, no session, the same for everyone), so worker.ts can serve the HTML without
// loading the Next.js server: a rendered page costs more CPU than the Workers free plan's 10 ms per request.
// worker.ts puts the visitor's saved appearance (the ct-theme cookie) on <html> as the root layout would. Links here
// are plain <a> (full page loads, no prefetch): a Next.js <Link> would prefetch /sign-in, a rendered page, on every view.
export const dynamic = 'force-static';

/** The public legal pages (no session needed: proxy.ts serves /privacy and /terms without one, by exact path). */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/sign-in" className={styles.brand}>
          Sovafit
        </a>
        <LegalNav />
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}

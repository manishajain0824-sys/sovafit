/**
 * "Privacy · Terms": the public legal pages, under the sign-in form and at the foot of the coach sidebar. Plain links
 * (a full page load, no prefetch): worker.ts serves that load from the build in about 1 ms with the saved appearance,
 * where an in-app navigation would load the Next.js server and show the build's default (Dark) theme.
 */
export function LegalLinks({ className }: { className?: string | undefined }) {
  return (
    <nav aria-label="Legal" className={className} data-ph-safe="">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
    </nav>
  );
}

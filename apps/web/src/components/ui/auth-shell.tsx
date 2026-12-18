import type { ReactNode } from 'react';
import { HandNote } from './hand-note';
import { cx } from './cx';
import { Logo } from './logo';
import styles from './auth-shell.module.css';
import ui from './ui.module.css';

/*
 * The coaching photo behind the signed-out pages: a coach guiding a client's push-up, graded warm to the app icon's
 * espresso and copper. Photo by Jonathan Borba on Unsplash (https://unsplash.com/photos/R0y_bEUjiOM), free to use under
 * the Unsplash License (checked 2026-11-30). Files: public/site/signin-coach-{800,1600}.{avif,webp,jpg}.
 */
const PHOTO = '/site/signin-coach';
const srcSet = (ext: string) => `${PHOTO}-800.${ext} 800w, ${PHOTO}-1600.${ext} 1600w`;
// Desktop: the page minus the docked panel (540 px, or 440 px on a landscape iPad, each tucked 28 px under the photo).
// iPad portrait and phones: a full-width band.
const PHOTO_SIZES = '(min-width: 1200px) calc(100vw - 512px), (min-width: 900px) calc(100vw - 412px), 100vw';

/**
 * Branded page frame for sign-in and other signed-out screens: a full-bleed coaching photo with a solid panel docked on
 * the right (desktop and landscape iPad); on iPad portrait and phones the photo is a band on top and the panel slides up
 * over it. The panel follows the coach's Appearance (Light or Dark, painter G6); the form sits in its one hero card.
 */
export function AuthShell({ title, note, footer, children }: { title: string; note?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.shell}>
      {/* Decorative: the page makes sense without it. */}
      <div className={styles.photo}>
        <picture>
          <source type="image/avif" srcSet={srcSet('avif')} sizes={PHOTO_SIZES} />
          <source type="image/webp" srcSet={srcSet('webp')} sizes={PHOTO_SIZES} />
          <img src={`${PHOTO}-1600.jpg`} srcSet={srcSet('jpg')} sizes={PHOTO_SIZES} alt="" width={1600} height={1067} fetchPriority="high" decoding="async" />
        </picture>
      </div>
      <main className={cx(styles.panel, ui.authScope)} data-auth-panel="">
        <header className={styles.header}>
          <Logo tone="metal" className={styles.logo} />
        </header>
        <div className={styles.mid}>
          <div className={styles.card}>
            <div className={styles.heading}>
              <h1 className={cx(ui.screenTitle, styles.title)}>{title}</h1>
              {note ? <HandNote className={styles.note}>{note}</HandNote> : null}
            </div>
            {children}
          </div>
        </div>
        <footer className={styles.footer}>
          {footer}
          {/* Also rendered by client pages (two-step set-up): the year could differ between server and browser at New Year. */}
          <p className={styles.copy} suppressHydrationWarning>© {new Date().getFullYear()} Sovafit</p>
        </footer>
      </main>
    </div>
  );
}

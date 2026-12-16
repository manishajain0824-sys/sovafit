import type { ReactNode } from 'react';
import { formatPlanMoney, headlineParts, priceColumns, safeContactUrl, type PlanDoc, type PlanPackage } from '@caltracker/shared';
import { PlanIcon } from '@/components/icons/plan-icons';
import { cx } from '@/components/ui/cx';
import { Carousel } from './carousel';
import styles from './plans-stage.module.css';

/** The people icon beside "Training options" in the footer. */
function Rule() {
  return <span className={styles.rule} aria-hidden="true" />;
}

/** One package card; the editor's live preview draws the very same one. */
export function PackageCard({ pkg, doc }: { pkg: PlanPackage; doc: PlanDoc }) {
  const columns = priceColumns(pkg, doc);
  const emphasis = pkg.emphasis === 'glow' ? styles.cardGlow : pkg.emphasis === 'outline' ? styles.cardOutline : styles.cardQuiet;
  return (
    <article className={cx(styles.card, emphasis)}>
      <header className={styles.cardHead}>
        <span className={styles.cardIcon}>
          <PlanIcon name={pkg.icon_key} size={44} />
        </span>
        <div className={styles.cardTitles}>
          <h2 className={styles.cardName}>{pkg.name}</h2>
          {pkg.subtitle ? <p className={styles.cardSub}>{pkg.subtitle}</p> : null}
        </div>
      </header>
      {pkg.includes_label ? (
        <div className={styles.includes}>
          <span>{pkg.includes_label}</span>
        </div>
      ) : (
        <hr className={styles.hair} />
      )}
      <ul className={styles.features}>
        {pkg.features.map((f) => (
          <li key={f.id} className={styles.feature}>
            <span className={styles.featureIcon}>
              <PlanIcon name={f.icon_key} size={26} />
            </span>
            <span className={styles.featureText}>
              <span className={styles.featureTitle}>{f.title}</span>
              {f.description ? <span className={styles.featureDesc}>{f.description}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {columns.length > 0 ? (
        <div className={styles.prices}>
          {columns.map((c) => (
            <div key={c.key} className={styles.price}>
              <span className={styles.priceCode}>{c.code}</span>
              {c.frequency ? <span className={styles.priceFreq}>{c.frequency}</span> : null}
              <span className={styles.priceAmount}>{formatPlanMoney(c.cents, doc.presentation.currency)}</span>
              <span className={styles.priceUnit}>{c.unit}</span>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

/**
 * The client-facing presentation, read-only by construction: nothing here edits (the editor is a separate bundle).
 * Always on its own charcoal stage, whatever the Light / Dark setting: that look is the product.
 */
export function PresentationStage({ doc, chrome }: { doc: PlanDoc; chrome?: ReactNode }) {
  const p = doc.presentation;
  const parts = headlineParts(p.headline);
  const link = safeContactUrl(p.contact_url);
  const items = doc.packages.map((pkg) => ({ key: pkg.id, name: pkg.name, node: <PackageCard pkg={pkg} doc={doc} /> }));
  return (
    <div className={styles.stage} data-accent={p.accent}>
      {chrome}
      <div className={styles.frame}>
        <header className={styles.brand}>
          {p.brand_name ? (
            <p className={styles.brandName}>
              <Rule />
              <span>{p.brand_name}</span>
              <Rule />
            </p>
          ) : null}
          {parts.length > 0 ? (
            <h1 className={styles.headline}>
              {parts.map((part, i) => (
                <span key={i}>
                  {i > 0 ? <span className={styles.dot}> • </span> : null}
                  <span className={i === parts.length - 1 && parts.length > 1 ? styles.headlineLast : styles.headlineWord}>{part}</span>
                </span>
              ))}
            </h1>
          ) : null}
          {p.subheading ? <p className={styles.subheading}>{p.subheading}</p> : null}
        </header>
        <Carousel items={items} label="Coaching packages" initial={Math.floor((items.length - 1) / 2)} />
        <footer className={styles.footer}>
          <span className={styles.footerIcon}>
            <PlanIcon name="users" size={34} />
          </span>
          <span className={styles.footerTitle}>{p.footer_title}</span>
          {doc.options.map((o) => (
            <span key={o.id} className={styles.option}>
              <span className={styles.optionCode}>{o.code}</span>
              <span className={styles.optionLabel}>{o.label}</span>
            </span>
          ))}
          {p.cta_label || p.contact_text ? (
            <span className={styles.contact}>
              {link ? (
                <a href={link} target="_blank" rel="noopener noreferrer">
                  {p.cta_label || p.contact_text}
                </a>
              ) : (
                <span>{p.cta_label || p.contact_text}</span>
              )}
            </span>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

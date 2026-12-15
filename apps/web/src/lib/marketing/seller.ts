// The seller's legal name, full address, phone and GSTIN, shown on the public legal and contact pages (Consumer
// Protection (E-Commerce) Rules 2020, rule 4). The repo is public, so these are never committed: they come from
// NEXT_PUBLIC_SELLER_* variables (.env.example, docs/runbooks/public-site.md). Pure (no Next.js imports).

export type Seller = { legalName: string | null; address: string | null; phone: string | null; gstin: string | null };
export type SellerField = keyof Seller;

/** Env variable names. NEXT_PUBLIC_ so Next inlines them at build time. */
export const SELLER_ENV_NAMES: Record<SellerField, string> = {
  legalName: 'NEXT_PUBLIC_SELLER_LEGAL_NAME',
  address: 'NEXT_PUBLIC_SELLER_ADDRESS',
  phone: 'NEXT_PUBLIC_SELLER_PHONE',
  gstin: 'NEXT_PUBLIC_SELLER_GSTIN',
};

type Env = Record<string, string | undefined>;

function clean(v: string | undefined): string | null {
  const t = v?.trim() ?? '';
  return t === '' ? null : t;
}

export function readSeller(env: Env): Seller {
  return {
    legalName: clean(env[SELLER_ENV_NAMES.legalName]),
    address: clean(env[SELLER_ENV_NAMES.address]),
    phone: clean(env[SELLER_ENV_NAMES.phone]),
    gstin: clean(env[SELLER_ENV_NAMES.gstin]),
  };
}

export function sellerComplete(env: Env): boolean {
  return Object.values(readSeller(env)).every((v) => v !== null);
}

/**
 * Seller from process.env. Each variable is named literally so Next.js can inline it (a computed
 * process.env[name] is not replaced in the browser or at build time).
 */
export function sellerFromProcessEnv(): Seller {
  return readSeller({
    NEXT_PUBLIC_SELLER_LEGAL_NAME: process.env.NEXT_PUBLIC_SELLER_LEGAL_NAME,
    NEXT_PUBLIC_SELLER_ADDRESS: process.env.NEXT_PUBLIC_SELLER_ADDRESS,
    NEXT_PUBLIC_SELLER_PHONE: process.env.NEXT_PUBLIC_SELLER_PHONE,
    NEXT_PUBLIC_SELLER_GSTIN: process.env.NEXT_PUBLIC_SELLER_GSTIN,
  });
}

export function sellerCompleteFromProcessEnv(): boolean {
  return Object.values(sellerFromProcessEnv()).every((v) => v !== null);
}

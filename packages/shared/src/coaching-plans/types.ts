/** The coaching presentation as the save RPC takes it and the browser reads it (supabase migration 20261210200000). */
export type PlanEmphasis = 'quiet' | 'outline' | 'glow';
export type PlanAccent = 'copper' | 'pine' | 'cream';

export type PlanPresentation = {
  brand_name: string;
  /** Segments split on " · "; the last one is drawn in the accent, italic. */
  headline: string;
  subheading: string;
  footer_title: string;
  cta_label: string;
  contact_text: string;
  contact_url: string | null;
  logo_path: string | null;
  use_coach_photo: boolean;
  accent: PlanAccent;
  currency: string;
};

export type PlanFeature = { id: string; title: string; description: string; icon_key: string };

export type PlanPackage = {
  id: string;
  name: string;
  subtitle: string;
  icon_key: string;
  includes_label: string;
  emphasis: PlanEmphasis;
  features: PlanFeature[];
};

export type PlanOption = { id: string; code: string; label: string; people: number };

export type PlanPrice = { package_id: string; option_id: string; sessions_per_week: number; price_cents: number };

export type PlanDoc = {
  presentation: PlanPresentation;
  packages: PlanPackage[];
  options: PlanOption[];
  prices: PlanPrice[];
};

/** A saved presentation: the document plus the revision the next save must quote. */
export type SavedPlan = { revision: number; doc: PlanDoc };

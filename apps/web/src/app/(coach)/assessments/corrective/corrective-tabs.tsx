import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadTemplates } from '../../clients/[clientId]/assessments/load';
import { loadCorrectiveLibrary } from './exercises/load';
import styles from './templates/templates.module.css';

/**
 * Assessments › Corrective's own sections (AS3): the assessment templates first (what an assessment starts from),
 * then the corrective exercises, each with its count.
 */
export async function CorrectiveTabs({ current }: { current: string }) {
  const { workspaceId } = await requireCoach();
  const [templates, library] = await Promise.all([loadTemplates(await createServerSupabase(), workspaceId), loadCorrectiveLibrary(workspaceId)]);
  const sections = [
    { href: '/assessments/corrective/templates', label: 'Templates', count: templates.length },
    { href: '/assessments/corrective/exercises', label: 'Exercises', count: library.items.length },
  ];
  return (
    <nav aria-label="Corrective sections">
      <ul className={styles.subTabs}>
        {sections.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className={cx(styles.subTab, s.href === current && styles.subTabOn)} aria-current={s.href === current ? 'page' : undefined}>
              {`${s.label} · ${s.count}`}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

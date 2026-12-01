'use client';

import { ClientCombobox, type ComboClient } from '@/components/client-combobox/client-combobox';
import styles from './activity.module.css';

/**
 * The Activity client filter, drawn as a dropdown ("Client: All ▾"): tap it for every client, or type a name (typos
 * forgiven), pick one and the feed narrows straight away via ?client=<id> (so links and Back keep working). The × shows
 * everyone again. The address changes in place (history.pushState, which Next.js's useSearchParams follows): the page
 * reads its own data in the browser, so there is nothing to ask the server for.
 */
export function ClientFilter({ clients, selectedId }: { clients: { id: string; name: string }[]; selectedId: string | null }) {
  // The names come as one string, so the whole name sits in firstName for the search.
  const options: ComboClient[] = clients.map((c) => ({ id: c.id, firstName: c.name, lastName: '' }));
  const selected = clients.find((c) => c.id === selectedId);
  return (
    <ClientCombobox
      clients={options}
      label="Filter by client"
      placeholder="All"
      dropdown={{ prefix: 'Client:' }}
      committed={selected?.name ?? ''}
      clearLabel="Show all clients"
      className={styles.filter}
      onPick={(c) => {
        if (c.id !== selectedId) window.history.pushState(null, '', `/activity?client=${c.id}`);
      }}
      onClear={() => {
        if (selectedId) window.history.pushState(null, '', '/activity');
      }}
    />
  );
}

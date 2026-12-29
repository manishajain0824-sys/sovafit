import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serviceClient } from './helpers';

// app_config is one row for the whole database: files that flip a switch in it take this lock, so runs on other workers
// (--repeat-each, retries) don't flip it under each other. A directory is created atomically, so it works as a lock
// across workers; one older than 5 minutes is left over from a killed run and is taken over.
const SWITCH_LOCK = join(tmpdir(), 'sovafit-e2e-billing-switch.lock');

export async function takeSwitchLock(): Promise<void> {
  for (;;) {
    try {
      mkdirSync(SWITCH_LOCK);
      return;
    } catch {
      try {
        if (Date.now() - statSync(SWITCH_LOCK).mtimeMs > 5 * 60_000) rmSync(SWITCH_LOCK, { recursive: true, force: true });
      } catch {
        // Released meanwhile: try again.
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

export const releaseSwitchLock = () => rmSync(SWITCH_LOCK, { recursive: true, force: true });

export async function setJoinConsent(on: boolean): Promise<void> {
  const { error } = await serviceClient().from('app_config').update({ join_consent_enabled: on }).eq('id', true);
  if (error) throw error;
}

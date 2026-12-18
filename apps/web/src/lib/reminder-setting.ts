import type { SettingRow } from './automations';

// Energy loop E7: the "Also remind the client the next morning" switch on the week plan is the existing A1-3
// 'missed_session' automation (20261214700000_a1_automations.sql), saved per client through save_automation_setting.
// Off by default (the owner's A1 decision). The client text is the existing one; nothing new is written here.

export type Reminder = { enabled: boolean; push: boolean; wording: { title: string; body: string } | null };

/** What applies to this client: their own row, else the all-clients row, else off. The wording is sent back unchanged on save
 * (save_automation_setting overwrites it), so a toggle never wipes custom text. */
export function reminderOf(rows: readonly SettingRow[], clientId: string): Reminder {
  const mine = rows.filter((r) => r.key === 'missed_session');
  const r = mine.find((x) => x.clientId === clientId) ?? mine.find((x) => x.clientId === null);
  return r ? { enabled: r.enabled, push: r.params.push === true, wording: r.wording } : { enabled: false, push: false, wording: null };
}

/** True when words a client reads contain "missed" (they never should; the coach side says "not logged"). */
export const sayssMissed = (text: string): boolean => /\bmiss(ed|es|ing)?\b/i.test(text);

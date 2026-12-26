// The server and storage behind join-consent.ts. Every read throws when it fails: the callers treat that as "don't ask".
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SavedAgreement } from '@caltracker/shared';
import { createAgreementQueue, missingAgreement, orAfter, readSwitch, shouldAsk, type AgreementTick, type SendResult } from './join-consent';
import { reportError } from './error-reporting';
import { fetchInProgressLog } from './log-api';
import { isNoSignal } from './network-failure';
import { supabase } from './supabase';

/** app_config.join_consent_enabled; readable signed out too (the join screen). */
export async function fetchSwitch(): Promise<boolean> {
  const { data, error } = await supabase.from('app_config').select('join_consent_enabled').maybeSingle();
  if (error) throw error;
  return data?.join_consent_enabled === true;
}

/** The switch, now: off when it can't be read. */
export const joinConsentOn = () => readSwitch(fetchSwitch);

/** What this person has agreed to (their own rows). */
export async function fetchSaved(userId: string): Promise<SavedAgreement[]> {
  const { data, error } = await supabase.from('user_agreements').select('kind, version').eq('user_id', userId);
  if (error) throw error;
  return data;
}

/** Saves one yes for the person who gave it. Sending it twice is safe. */
export async function sendTick(userId: string, tick: AgreementTick): Promise<SendResult> {
  try {
    const { data, error: signedOut } = await supabase.auth.getSession();
    if (data.session?.user.id !== userId) return isNoSignal(signedOut) ? 'offline' : 'kept';
    const { error } = await supabase
      .rpc('save_my_agreements', { p_agreements: tick.agreements, p_source: tick.source, p_agreed_at: tick.agreedAt })
      // This person's own sign-in: if the account changes meanwhile, it can't be saved for someone else.
      .setHeader('Authorization', `Bearer ${data.session.access_token}`);
    if (!error) return 'sent';
    if (isNoSignal(error)) return 'offline';
    // Refused (e.g. a version the server doesn't know): the yes stays and is tried again. The code only, once a session.
    reportError('other', Object.assign(new Error('agreement not saved'), { code: error.code }), { step: 'save_agreement' });
    return 'kept';
  } catch (e) {
    return isNoSignal(e) ? 'offline' : 'kept';
  }
}

/** The yeses waiting on this phone. */
export const agreementQueue = createAgreementQueue({ storage: AsyncStorage, send: sendTick });

/** A client who has already joined: ask now? */
export const askExistingClient = (userId: string) =>
  shouldAsk({
    switchOn: fetchSwitch,
    saved: () => fetchSaved(userId),
    workoutOnServer: async () => (await fetchInProgressLog()) !== null,
    waiting: () => agreementQueue.waiting(userId),
  });

/** A signed-in person asked "Join <business>?": show the box? Not when it can't be read, or they agreed before. */
export const askOnJoin = (userId: string) =>
  orAfter(3000, async () => (await fetchSwitch()) && missingAgreement(await fetchSaved(userId), await agreementQueue.waiting(userId)), false);

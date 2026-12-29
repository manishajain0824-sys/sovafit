// The phone's one offline AMRAP score list (amrap-scores.ts), on AsyncStorage and the real server read.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAmrapScoreList, fetchAmrapLogs } from './amrap-scores';
import { isSignedInAs } from './me';

/** Read only for the person signed in, before and after the read: never saved under another account. */
async function fetchLogs(userId: string) {
  if (!isSignedInAs(userId)) throw new Error('amrap scores: signed out');
  const logs = await fetchAmrapLogs(userId);
  if (!isSignedInAs(userId)) throw new Error('amrap scores: signed out');
  return logs;
}

export const amrapScores = createAmrapScoreList({ storage: AsyncStorage, fetchLogs, now: () => Date.now() });

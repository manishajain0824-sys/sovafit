// Every Sign out button goes through here: it first counts what this phone would delete that isn't on the server
// yet (signOutMessage), asks, signs out, and says so when the sign-out didn't take.
import { Alert } from 'react-native';
import { SIGN_OUT_QUESTION, signOutMessage } from './settings-logic';
import { SIGN_OUT_FAILED, signOutAndForget, unsentOnThisPhone } from './sign-out';

/** Signs out now; "Couldn't sign out. Try again." when the session is still there (nothing was wiped). */
export async function signOutNow(): Promise<boolean> {
  const ok = await signOutAndForget().catch(() => false);
  if (!ok) Alert.alert(SIGN_OUT_FAILED);
  return ok;
}

/** "Sign out of Sovafit?" with the unsent-items warning, then signOutNow(). */
export async function askToSignOut(): Promise<void> {
  const unsent = await unsentOnThisPhone();
  Alert.alert(SIGN_OUT_QUESTION, signOutMessage(unsent), [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOutNow() },
  ]);
}

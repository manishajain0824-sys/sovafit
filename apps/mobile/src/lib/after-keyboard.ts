import { Keyboard } from 'react-native';

/**
 * Runs `fn` once the keyboard is down. A sheet (RN Modal) opened while the keyboard is still up can show only its
 * scrim on iOS, so the keyboard goes first. If the hide event never comes, `fn` still runs after `fallbackMs`.
 */
export function afterKeyboard(fn: () => void, fallbackMs = 500): void {
  if (!Keyboard.isVisible()) {
    fn();
    return;
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    sub.remove();
    clearTimeout(timer);
    fn();
  };
  const sub = Keyboard.addListener('keyboardDidHide', run);
  const timer = setTimeout(run, fallbackMs);
  Keyboard.dismiss();
}

// The "Your account has been deleted" screen signs out and wipes the phone as it opens. It is reachable by a
// caltracker://account-deleted link too, so it only does that when this app run's Delete account just succeeded:
// delete-account.tsx grants the pass after the server confirmed, and the screen clears it once signed out. Held in
// memory only, so it never survives a restart. Anyone else landing there is sent to "/".
let granted = false;

export function grantAccountDeletedPass(): void {
  granted = true;
}

export function accountDeletedPassed(): boolean {
  return granted;
}

export function clearAccountDeletedPass(): void {
  granted = false;
}

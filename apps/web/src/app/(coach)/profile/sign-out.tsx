'use client';

import { Button } from '@/components/ui';
import { useSignOutQuestion } from '@/components/sign-out/sign-out-question';
import styles from './profile.module.css';

/** Sign out, at the foot of Profile. It asks first: signing out by accident means typing the email and password again. */
export function SignOut({ userId }: { userId: string }) {
  const { ask, question } = useSignOutQuestion(userId);
  return (
    <>
      <Button variant="secondary" className={styles.signOutButton} onClick={() => ask()} data-ph-capture-attribute-label="sign_out_open" phSafe>
        Sign out
      </Button>
      {question}
    </>
  );
}

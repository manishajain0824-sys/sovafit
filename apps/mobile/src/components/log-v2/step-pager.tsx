// Logger v2: the part of a step that used to page natively on its own (the superset strip, the single header). A
// swipe there is now the step body's (logger-v2-pages.tsx): the whole step follows the finger and moves exactly one
// step with the side-by-side transition, so nothing pages twice or pops. This keeps the strip's and header's layout
// and test id.
import type { ReactNode } from 'react';
import { View } from 'react-native';

export function StepPager({ testID, children }: { stepKey: string; prevName: string | null; nextName: string | null; onPrev: () => void; onNext: () => void; peekInset?: number; testID: string; children: ReactNode }) {
  return <View testID={testID}>{children}</View>;
}

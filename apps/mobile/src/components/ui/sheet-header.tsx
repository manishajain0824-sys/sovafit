import { useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Divider } from '@/components/ui/divider';
import { space as themeSpace } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * The title row of a page sheet whose form scrolls below it (Log a metric, Add / Rename metric, injury flag). It keeps
 * room under the title, and once the form is scrolled up under it (as it is with the number pad up: the form scrolls
 * down towards its end) a hairline marks the edge, so the clipped chips never read as sliding under the title (head coach
 * check, 3 Dec 2026: "Weight" half hidden behind "Log a metric"). The form below starts `sheetFormTop` lower, so with
 * the header's own 12 pt the resting layout keeps its 16 pt under the title.
 */
export function SheetHeader({ scrolled, children }: { scrolled: boolean; children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={[styles.row, { paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[3], gap: space[2] }]}>
      {children}
      {scrolled ? <Divider edge="bottom" /> : null}
    </View>
  );
}

/** The form's top padding under a SheetHeader (the header keeps the rest of the room). */
export const sheetFormTop = themeSpace[1];

/** Content scrolled up by more than this many points sits under the header. */
const SCROLLED_AT = 1;

export const isScrolledUnder = (offsetY: number): boolean => offsetY > SCROLLED_AT;

/** Whether the sheet's form is scrolled up under its header; spread `onScroll` and `scrollEventThrottle` on the ScrollView. */
export function useScrolledUnder() {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const under = isScrolledUnder(e.nativeEvent.contentOffset.y);
    setScrolled((was) => (was === under ? was : under));
  }, []);
  return { scrolled, scrollProps: { onScroll, scrollEventThrottle: 32 } };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});

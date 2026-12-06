import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, LayoutAnimation, Platform, View, type HostInstance, type KeyboardEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bottomPad, keyboardOverlap } from '@/lib/keyboard-overlap';

/**
 * Keeps its bottom (a composer, a Next button, a focused answer) above the iOS keyboard, wherever it sits on the
 * screen. React Native's KeyboardAvoidingView works the overlap out from its frame relative to its parent, so under
 * a safe area, a header or a banner, inside a tab screen, it pads too little and the bottom stays under the keyboard
 * (Luca, build 10: the coach chat). This one measures its own frame in window coordinates each time the keyboard
 * moves and pads by exactly what the keyboard covers. Not for page sheets: those have their own window origin (see
 * log-metric-sheet.tsx).
 *
 * `safeBottom`: set it when the view runs to the bottom of the screen with nothing below it (a pushed screen whose
 * SafeAreaView leaves out 'bottom', no tab bar). Its bottom then stays clear of the home indicator while the keyboard
 * is down, and sits straight on the keyboard when it is up. Leave it off inside a tab: the tab bar already clears it.
 */
export function KeyboardAvoid({ style, children, testID, safeBottom = false }: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  testID?: string;
  safeBottom?: boolean;
}) {
  const ref = useRef<HostInstance>(null);
  const [pad, setPad] = useState(0);
  const inset = useSafeAreaInsets().bottom;

  useEffect(() => {
    if (Platform.OS === 'android') {
      // Android (edge to edge) doesn't shrink the window for the keyboard and has no keyboardWill* events: measure once
      // it is up (the Android emulator check, 1 Dec 2026: the coach chat's composer sat under the keyboard).
      const show = Keyboard.addListener('keyboardDidShow', (e) => {
        ref.current?.measureInWindow((_x, y, _w, h) => setPad(keyboardOverlap(y, h, e.endCoordinates.screenY)));
      });
      const hide = Keyboard.addListener('keyboardDidHide', () => setPad(0));
      return () => {
        show.remove();
        hide.remove();
      };
    }
    if (Platform.OS !== 'ios') return;
    const animate = (e: KeyboardEvent) => {
      if (e.duration > 0) LayoutAnimation.configureNext(LayoutAnimation.create(e.duration, LayoutAnimation.Types.keyboard, LayoutAnimation.Properties.opacity));
    };
    const move = Keyboard.addListener('keyboardWillChangeFrame', (e) => {
      // The padding is inside the view, so its outer frame (what is measured) doesn't change with it.
      ref.current?.measureInWindow((_x, y, _w, h) => {
        animate(e);
        setPad(keyboardOverlap(y, h, e.endCoordinates.screenY));
      });
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      animate(e);
      setPad(0);
    });
    return () => {
      move.remove();
      hide.remove();
    };
  }, []);

  return (
    <View ref={ref} style={[style, { paddingBottom: bottomPad(pad, safeBottom ? inset : 0) }]} testID={testID}>
      {children}
    </View>
  );
}

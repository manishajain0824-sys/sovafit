import * as Haptics from 'expo-haptics';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { MenuIcon } from '@/components/ui/menu-sheet';
import { swipeClaims, swipeOffset, swipeReplies } from '@/lib/reply-logic';
import { palette } from '@/theme/theme';

/**
 * Swipe a message right to reply: it slides, an arrow comes in, a light tap says far enough. React Native's own
 * PanResponder (no native module, so it ships over the air). Screen readers use "Reply" in the message menu.
 */
export function SwipeToReply({ onReply, children }: { onReply: (() => void) | undefined; children: ReactNode }) {
  const [x] = useState(() => new Animated.Value(0));
  const reply = useRef(onReply);
  reply.current = onReply;
  const armed = useRef(false);
  const pan = useMemo(() => {
    const back = () => {
      armed.current = false;
      Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    };
    return PanResponder.create({
      // Capture: a drag that starts on a photo or the bubble still swipes.
      onMoveShouldSetPanResponderCapture: (_e, g) => reply.current !== undefined && swipeClaims(g.dx, g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        x.setValue(swipeOffset(g.dx));
        const far = swipeReplies(g.dx);
        if (far && !armed.current) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        armed.current = far;
      },
      onPanResponderRelease: (_e, g) => {
        if (swipeReplies(g.dx)) reply.current?.();
        back();
      },
      onPanResponderTerminate: back,
    });
  }, [x]);
  return (
    <View {...pan.panHandlers}>
      <Animated.View pointerEvents="none" style={[styles.arrow, { opacity: x.interpolate({ inputRange: [0, 56], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <MenuIcon name="reply" color={palette.text2} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  arrow: { position: 'absolute', left: 8, top: 0, bottom: 0, justifyContent: 'center' },
});

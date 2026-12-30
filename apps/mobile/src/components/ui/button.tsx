import { Link, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ColorValue, type LayoutChangeEvent } from 'react-native';
import { buttonBase, borderWidth, buttonMinHeight, pressDepth, tapTarget } from '@caltracker/design-tokens';
import { DISABLED_OUTLINE_WIDTH, disabledButtonColors } from '@/theme/disabled-button';
import { copperButton, onPhoto as photoColors, palette, photoTextShadow, pillFill, primaryPressed } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '@/lib/use-large-text';
import { buttonLabelFit } from '@/lib/large-text';
import { longWordMaxScale } from '@/lib/word-fit';
import { buttonState, softDisabled } from './button-state';

export type ButtonVariant = 'primary' | 'secondary' | 'finish';

/**
 * A hook tracking one accessibility setting, null until it has been read once. The last value is kept for the app's
 * life, so later screens start with it at once. For screens that must start with the right value (the sticker reveal).
 */
function cachedSetting(
  read: () => Promise<boolean>,
  event: 'reduceMotionChanged' | 'screenReaderChanged' | 'reduceTransparencyChanged',
): () => boolean | null {
  let cache: boolean | null = null;
  return function useSetting() {
    const [value, setValue] = useState<boolean | null>(cache);
    useEffect(() => {
      let alive = true;
      const set = (v: boolean) => {
        cache = v;
        if (alive) setValue(v);
      };
      void read().then(set);
      const sub = AccessibilityInfo.addEventListener(event, set);
      return () => {
        alive = false;
        sub.remove();
      };
    }, []);
    return value;
  };
}

/** The iOS/Android "Reduce Motion" setting; null until first read. */
export const useReduceMotionSetting = cachedSetting(() => AccessibilityInfo.isReduceMotionEnabled(), 'reduceMotionChanged');
/** The iOS "Reduce Transparency" setting (photos behind cards give way to the plain card); null until first read. */
export const useReduceTransparencySetting = cachedSetting(() => AccessibilityInfo.isReduceTransparencyEnabled(), 'reduceTransparencyChanged');
/** Whether VoiceOver/TalkBack is on; null until first read. */
export const useScreenReaderSetting = cachedSetting(() => AccessibilityInfo.isScreenReaderEnabled(), 'screenReaderChanged');

/** Tracks the iOS/Android "Reduce Motion" setting (false until read). */
export function useReduceMotion(): boolean {
  return useReduceMotionSetting() ?? false;
}

// Copper = primary (UI rules §2.1). Finish is the same copper button. No under-shadow base any more.
const FACE: Record<ButtonVariant, { fill: ColorValue; base: ColorValue | null; label: ColorValue }> = {
  primary: { fill: palette.primary, base: null, label: palette.onPrimary },
  secondary: { fill: 'transparent', base: null, label: palette.text },
  finish: { fill: palette.primary, base: null, label: palette.onPrimary },
};

/** The label's room to the pill's round ends, each side. */
const FACE_SIDE = 24;
/** A spinner or small icon beside the label, with its gap. */
const ICON_ROOM = 32;

const widest = (e: LayoutChangeEvent) => {
  const { width } = e.nativeEvent.layout;
  return (seen: number) => Math.max(seen, width);
};

const COPPER_FACE = { fill: copperButton.fill, base: null, label: copperButton.label };

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  testID?: string;
  disabled?: boolean;
  /** Working (Saving, Posting): keeps its fill, shows a spinner by the label, takes no taps, announced as busy. */
  busy?: boolean;
  /** 'logging': the workout logging pages' bigger label. */
  size?: 'regular' | 'logging';
  /** A small decorative icon after the label (e.g. open-in-new); the label carries the meaning. */
  icon?: ReactNode | ((color: ColorValue) => ReactNode);
  /** Draw the icon before the label (the swap sheet's "⇄ Swap meal"). */
  iconFirst?: boolean;
  /** Puts `icon` before the label instead (e.g. Share list's share icon). */
  iconBefore?: boolean;
  /**
   * Over a workout photo (card-photo.tsx): a secondary button gets the see-through dark fill and a light label in both
   * themes, so it reads over the photo; primary buttons are solid and stay as they are.
   */
  onPhoto?: boolean;
  /**
   * The button copper in both themes (#9A5835, deep copper while pressed; light label 4.6 : 1 or better at any size):
   * the workout summary's Done, to sit with the progress recap (head coach #46).
   */
  copper?: boolean;
  /**
   * Soft disabled (UI rules 4.2): keeps its own look at 50%, stays focusable and reports itself as disabled to VoiceOver;
   * a tap does nothing but announce `ariaHint` ("Pick a meal first"). Use it instead of `disabled` when the reason is shown.
   */
  ariaDisabled?: boolean;
  /** Read after the label; said again when a soft-disabled button is tapped. */
  ariaHint?: string;
  /** The largest text size the label grows to (the Workout Summary passes 2.6). Unset: no limit, as before. */
  maxFontScale?: number;
  /** At large text a label of several words shrinks to stay on one line (a pinned foot must not grow). */
  oneLine?: boolean;
};

/**
 * Chunky button. Primary and finish sit on a coloured base (a hard-edged lip under the face) and sink 2 pt when pressed
 * (they fade instead when Reduce Motion is on).
 */
export function Button({ title, onPress, oneLine = false, variant = 'primary', testID, disabled = false, busy = false, size = 'regular', icon, iconFirst = false, iconBefore = false, onPhoto = false, copper = false, ariaDisabled = false, ariaHint, maxFontScale }: ButtonProps) {
  const { text, logText, device, radius, lift, bigLabel, colors } = useTheme();
  const reduceMotion = useReduceMotion();
  const face = copper && variant !== 'secondary' ? COPPER_FACE : FACE[variant];
  const label = size === 'logging' ? logText('button') : text('button');
  // White on bright orange (light-theme refresh) is large text only: primary and finish labels are 19 pt there.
  const fontSize = (variant !== 'secondary' && !copper && bigLabel()?.fontSize) || label.fontSize;
  // At large text a one-word label shrinks to its line instead of breaking inside the word (buttonLabelFit); a label of
  // several words stops growing where its longest word fills the line ("Join Demo Coaching", longWordMaxScale).
  const large = useLargeText();
  const { fontScale } = useWindowDimensions();
  const [faceWidth, setFaceWidth] = useState(0);
  const besideLabel = icon || busy ? ICON_ROOM : 0;
  const oneWord = oneLine && large ? { numberOfLines: 1 as const, adjustsFontSizeToFit: true as const, minimumFontScale: 0.5 } : buttonLabelFit(title, large);
  const wordScale = oneWord.numberOfLines ? undefined : longWordMaxScale(title, fontSize ?? 0, faceWidth - 2 * FACE_SIDE - besideLabel, fontScale);
  const maxScale = maxFontScale && wordScale ? Math.min(maxFontScale, wordScale) : maxFontScale ?? wordScale;
  const fit = { ...oneWord, ...(maxScale ? { maxFontSizeMultiplier: maxScale } : {}) };
  const photoPill = onPhoto && variant === 'secondary';
  // Disabled (every variant, every theme): the muted fill, the secondary-text label and a 1 px strong-border outline,
  // no shadow, no press (disabledButtonColors; ratios in disabled-button.test.ts). A pill on a photo keeps its own
  // look and fades. Busy is not disabled-looking: it keeps its fill and shows a spinner (audit D3, UI rules §4.3).
  const state = buttonState({ disabled, busy, photoPill });
  const off = !state.interactive;
  const soft = softDisabled({ ariaDisabled, disabled, busy });
  const muted = state.muted;
  const offColors = disabledButtonColors(colors);
  const labelColor = muted ? offColors.label : photoPill ? photoColors.text : face.label;
  // The pressed fill is deep, so its label is white (Obsidian on Deep Copper is only 2.8 : 1).
  const shownLabel = (pressed: boolean) => (pressed && !off && variant !== 'secondary' ? colors.onPressed : labelColor);
  // An icon given as a function is drawn in the label's colour in every state (enabled, pressed, disabled).
  const shownIcon = (pressed: boolean) => (typeof icon === 'function' ? icon(shownLabel(pressed)) : icon);

  return (
    <Pressable
      testID={testID}
      onPress={() => {
        if (soft.tapActs) onPress();
        else if (ariaHint) AccessibilityInfo.announceForAccessibility(ariaHint);
      }}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: soft.reportsDisabled || !state.interactive, busy }}
      {...(ariaHint ? { accessibilityHint: ariaHint } : {})}
      style={[styles.wrap, { paddingBottom: face.base ? buttonBase : 0 }, state.faded && styles.disabled, soft.soft && styles.soft]}
    >
      {({ pressed }) => (
        <>
          {face.base ? (
            <View style={[styles.base, { backgroundColor: face.base, borderRadius: radius.pill }]} />
          ) : null}
          <View
            // Android: the face is always its own native view, so the pressed style (sink or fade) never flattens or
            // unflattens it and so never moves the label between native parents mid-press. Such a move on a screen
            // being popped (Done on the workout summary) is what threw "View already has a parent" (8 Dec 2026).
            collapsable={Platform.OS === 'android' ? false : undefined}
            // The widest seen: a pill as narrow as its label must not shrink it again and again.
            {...(large ? { onLayout: (e: LayoutChangeEvent) => setFaceWidth(widest(e)) } : {})}
            style={[
              styles.face,
              {
                minHeight: buttonMinHeight[device],
                backgroundColor: face.fill,
                borderRadius: radius.pill,
              },
              // Light-theme refresh: a white pill with a 1 px outline and a small shadow (lift('button')).
              variant === 'secondary' && !photoPill && !muted && (lift('button') ? [styles.whitePill, lift('button')] : styles.secondary),
              photoPill && styles.photoPill,
              // Pressed: the fill deepens (Dark Deep Copper, Light darker Deep Slate) and the label turns white; disabled is muted (above).
              variant !== 'secondary' && pressed && !off && !soft.soft && styles.pressedFill,
              muted && { backgroundColor: offColors.fill, borderWidth: DISABLED_OUTLINE_WIDTH, borderColor: offColors.outline },
              pressed && !off && !soft.soft && (reduceMotion ? styles.faded : { transform: [{ translateY: pressDepth }] }),
            ]}
          >
            {icon || state.spinner ? (
              <View style={styles.withIcon}>
                {(iconFirst || iconBefore) && !state.spinner ? shownIcon(pressed) : null}
                {state.spinner ? <ActivityIndicator size="small" color={labelColor} testID={testID ? `${testID}-busy` : undefined} /> : null}
                <Text style={[label, { color: shownLabel(pressed), fontSize }, styles.centre, photoPill && photoTextShadow]} {...fit}>{title}</Text>
                {state.spinner || (iconFirst || iconBefore) ? null : shownIcon(pressed)}
              </View>
            ) : (
              <Text style={[label, { color: shownLabel(pressed), fontSize }, styles.centre, photoPill && photoTextShadow]} {...fit}>{title}</Text>
            )}
          </View>
        </>
      )}
    </Pressable>
  );
}

type TextButtonProps = {
  title: string;
  testID?: string;
  /** Delete, Remove, Block: red text (the action itself asks to confirm). */
  destructive?: boolean;
  /** 'start': flush with the text it sits under (no side padding) instead of centred. */
  align?: 'center' | 'start';
  /** The largest text size it grows to, where it is pinned and would take the list's room. */
  maxScale?: number;
} & ({ href: Href; replace?: boolean; onPress?: never } | { onPress: () => void; href?: never; replace?: never });

/** Ink, underlined text that acts as a link or a quiet button. At least 44 pt tall to tap. */
export function TextButton({ title, testID, href, replace, onPress, destructive = false, align = 'center', maxScale }: TextButtonProps) {
  const { text } = useTheme();
  const body = (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole={href ? 'link' : 'button'}
      hitSlop={4}
      style={({ pressed }) => [styles.textButton, align === 'start' && styles.textButtonStart, pressed && styles.faded]}
    >
      <Text style={[text('body'), styles.underline, destructive && styles.destructive]} {...(maxScale ? { maxFontSizeMultiplier: maxScale } : {})}>
        {title}
      </Text>
    </Pressable>
  );
  return href ? (
    <Link href={href} replace={replace} asChild>
      {body}
    </Link>
  ) : (
    body
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch' },
  base: { position: 'absolute', left: 0, right: 0, bottom: 0, top: buttonBase },
  face: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: FACE_SIDE, paddingVertical: 12 },
  secondary: { borderWidth: borderWidth.secondaryButton, borderColor: palette.line },
  whitePill: { backgroundColor: pillFill },
  photoPill: { backgroundColor: photoColors.pillFill, borderWidth: 1, borderColor: photoColors.pillEdge },
  pressedFill: { backgroundColor: primaryPressed },
  centre: { textAlign: 'center' },
  withIcon: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  disabled: { opacity: 0.7 },
  soft: { opacity: 0.5 },
  faded: { opacity: 0.75 },
  textButton: { minHeight: tapTarget.min, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 8 },
  textButtonStart: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  underline: { textDecorationLine: 'underline', textAlign: 'center' },
  destructive: { color: palette.danger },
});

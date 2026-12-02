// Logger v2: an exercise name that wraps on whole words only. When iOS would break a long word across lines
// ("Dumbbel / l Bench Press"), the type shrinks step by step (lib/fit-name.ts) down to `minScale`; past that, the
// name stops at `lines` lines with "…". The scale is tied to the name, size, lines and the system text size, so a new
// name (a swipe) or a Dynamic Type change starts at full size in the same render: no paint at an old scale.
import { useState } from 'react';
import { Text, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';
import { fitKey, nextScale, splitsWord } from '@/lib/fit-name';

export function FitName({
  name,
  fontSize,
  lineHeight,
  lines,
  minScale = 0.7,
  maxFontSizeMultiplier,
  style,
  testID,
}: {
  name: string;
  fontSize: number;
  lineHeight: number;
  /** At most this many lines, then "…". */
  lines: number;
  minScale?: number;
  maxFontSizeMultiplier?: number;
  style: StyleProp<TextStyle>;
  testID?: string;
}) {
  const { fontScale } = useWindowDimensions();
  const key = fitKey(name, fontSize, lines, fontScale);
  const [fit, setFit] = useState({ key, scale: 1 });
  // Derived in render: a stale fit (another name, size or text size) counts as full size at once.
  const scale = fit.key === key ? fit.scale : 1;
  return (
    <Text
      testID={testID}
      numberOfLines={lines}
      ellipsizeMode="tail"
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      onTextLayout={(e) => {
        if (!splitsWord(name, e.nativeEvent.lines)) return;
        const next = nextScale(scale, minScale);
        // Only for the name on screen now: a layout from an older name's frame is ignored.
        if (next !== null) setFit((f) => ((f.key === key ? f.scale : 1) === scale ? { key, scale: next } : f));
      }}
      style={[style, { fontSize: fontSize * scale, lineHeight: lineHeight * scale }]}
    >
      {name}
    </Text>
  );
}

// Logger v2: an exercise name that wraps on whole words only. When iOS would break a long word across lines
// ("Dumbbel / l Bench Press"), the type shrinks step by step (lib/fit-name.ts) down to `minScale`; past that, the
// name stops at `lines` lines with "…".
import { useEffect, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { nextScale, splitsWord } from '@/lib/fit-name';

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
  const [scale, setScale] = useState(1);
  // A new name (or size) starts again at full size.
  useEffect(() => setScale(1), [name, fontSize]);
  return (
    <Text
      testID={testID}
      numberOfLines={lines}
      ellipsizeMode="tail"
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      onTextLayout={(e) => {
        if (!splitsWord(name, e.nativeEvent.lines)) return;
        const next = nextScale(scale, minScale);
        if (next !== null) setScale(next);
      }}
      style={[style, { fontSize: fontSize * scale, lineHeight: lineHeight * scale }]}
    >
      {name}
    </Text>
  );
}

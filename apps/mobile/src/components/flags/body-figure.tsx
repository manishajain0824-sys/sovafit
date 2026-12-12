import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, View, type GestureResponderEvent } from 'react-native';
import Svg, { ClipPath, Defs, Ellipse, G, Path, Circle, Text as SvgText } from 'react-native-svg';
import {
  FIGURE_HEAD,
  FIGURE_HEIGHT,
  FIGURE_MUSCLES,
  FIGURE_SILHOUETTE,
  FIGURE_WIDTH,
  pinOrRegionAt,
  viewerLeftSide,
  type BodyView,
  type MapPin,
  type MapTarget,
} from '@caltracker/shared';
import { tapTarget } from '@caltracker/design-tokens';
import { useTheme } from '@/theme/use-theme';

const MIRROR = `translate(${FIGURE_WIDTH},0) scale(-1,1)`;

/** True while VoiceOver is on: a tap on the figure then names no body part (the sheet asks which one instead). */
function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((v) => alive && setOn(v));
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/**
 * The body figure from the coach website (packages/shared/src/anatomy/figure.ts), drawn with react-native-svg in the
 * app's map colours, with flag pins as on the coach site: an ink dot (numbered on the big figure) in an amber dashed
 * ring. With `onTap` the whole figure is one button: a tap reports the body part under the finger (shared
 * hitTarget, snapping within 22 pt so every part is a 44 pt target); a tap on a pin's ring reports that pin's body part
 * and side (pinOrRegionAt), so it opens its own flag. With VoiceOver on it reports null.
 */
export function BodyFigure({
  view,
  width,
  pins = [],
  numbered = false,
  label,
  hint,
  onTap,
  testID,
}: {
  view: BodyView;
  /** On-screen width in points; the height follows the 200 × 420 drawing. */
  width: number;
  pins?: readonly MapPin[];
  /** Pin numbers that match the list (the big figure); small figures show plain dots. */
  numbered?: boolean;
  /** Names the figure (and the button, with onTap). */
  label: string;
  hint?: string;
  onTap?: (hit: MapTarget | null) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  const screenReader = useScreenReader();
  const height = (width * FIGURE_HEIGHT) / FIGURE_WIDTH;
  const scale = width / FIGURE_WIDTH;
  // Drawing units per point, so pins keep their size on screen at any figure size.
  const k = 1 / scale;
  const left = viewerLeftSide(view);
  const shapes = Object.entries(FIGURE_MUSCLES[view]);
  const clipId = `clip-${view}`;

  const svg = (
    <Svg width={width} height={height} viewBox={`0 0 ${FIGURE_WIDTH} ${FIGURE_HEIGHT}`} pointerEvents="none" accessible={false}>
      <Defs>
        <ClipPath id={clipId}>
          <Path d={FIGURE_SILHOUETTE} />
          <Path d={FIGURE_SILHOUETTE} transform={MIRROR} />
        </ClipPath>
      </Defs>
      <Ellipse cx={FIGURE_HEAD.cx} cy={FIGURE_HEAD.cy} rx={FIGURE_HEAD.rx} ry={FIGURE_HEAD.ry} fill={colors.mapSkin} stroke={colors.mapOutline} strokeWidth={1.4} />
      <Path d={FIGURE_SILHOUETTE} fill="none" stroke={colors.mapOutline} strokeWidth={2.8} />
      <Path d={FIGURE_SILHOUETTE} fill="none" stroke={colors.mapOutline} strokeWidth={2.8} transform={MIRROR} />
      <Path d={FIGURE_SILHOUETTE} fill={colors.mapSkin} />
      <Path d={FIGURE_SILHOUETTE} fill={colors.mapSkin} transform={MIRROR} />
      <G clipPath={`url(#${clipId})`}>
        {shapes.map(([id, d]) => (
          <Path key={`l-${id}`} d={d} fill={colors.mapRegion} stroke={colors.bg} strokeWidth={1.6} strokeLinejoin="round" />
        ))}
        <G transform={MIRROR}>
          {shapes.map(([id, d]) => (
            <Path key={`r-${id}`} d={d} fill={colors.mapRegion} stroke={colors.bg} strokeWidth={1.6} strokeLinejoin="round" />
          ))}
        </G>
      </G>
      {pins.map((p) => (
        <Circle key={`ring-${p.key}`} cx={p.x} cy={p.y} r={(numbered ? 15 : 9) * k} fill={colors.warning} fillOpacity={0.35} stroke={colors.warning} strokeWidth={1.6 * k} strokeDasharray={`${3 * k} ${2 * k}`} />
      ))}
      {pins.map((p) => (
        <G key={`pin-${p.key}`}>
          <Circle cx={p.x} cy={p.y} r={(numbered ? 9 : 4.5) * k} fill={colors.selected} stroke={colors.bg} strokeWidth={(numbered ? 2 : 1.4) * k} />
          {numbered ? (
            <SvgText x={p.x} y={p.y + 4.2 * k} textAnchor="middle" fontSize={12 * k} fontWeight="800" fill={colors.onSelected}>
              {p.label}
            </SvgText>
          ) : null}
        </G>
      ))}
      {numbered ? (
        <G>
          <SvgText x={20} y={412} fontSize={15} fontWeight="800" fill={colors.text2}>
            {left}
          </SvgText>
          <SvgText x={170} y={412} fontSize={15} fontWeight="800" fill={colors.text2}>
            {left === 'L' ? 'R' : 'L'}
          </SvgText>
        </G>
      ) : null}
    </Svg>
  );

  if (!onTap) {
    return (
      <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height }}>
        {svg}
      </View>
    );
  }
  const press = (e: GestureResponderEvent) => {
    if (screenReader) return onTap(null);
    const { locationX, locationY } = e.nativeEvent;
    // A tap on a pin's ring is that pin's flag (an anchored pin can sit over another part's shape).
    const point = { x: locationX / scale, y: locationY / scale };
    onTap(pinOrRegionAt(view, point, pins, (numbered ? 15 : 9) * k, { areas: true, tolerance: tapTarget.min / 2 / scale }));
  };
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={press}
      style={{ width, height, minWidth: tapTarget.min, minHeight: tapTarget.min }}
    >
      {svg}
    </Pressable>
  );
}

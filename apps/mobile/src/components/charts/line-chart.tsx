import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { useTheme } from '@/theme/use-theme';

export type ChartPoint = { x: number; y: number; label: string };

const H = 220;
const PAD = { top: 14, right: 18, bottom: 30, left: 58 };

/**
 * The app's one time-series chart (Strength, Metrics), drawn with react-native-svg in `useTheme().colors`. Tap near a point
 * to pick it; press and hold (or drag sideways) to scrub along the line, like Apple Health. With a screen reader the
 * chart is one adjustable element (swipe up or down to move between points) and reads the chosen point.
 */
export function LineChart({
  points,
  title,
  yLabel,
  xLabel,
  onPick,
  resetKey,
  xDomain,
  readout = false,
  testID,
}: {
  points: readonly ChartPoint[];
  title: string;
  yLabel: (y: number) => string;
  xLabel: (x: number) => string;
  /** Called with the chosen point, so the screen can show its text. */
  onPick?: (index: number) => void;
  /** Change it to jump back to the latest point (the screen resets its own pick at the same time). */
  resetKey?: string;
  /** The x range to draw (e.g. the chosen time window); widened if a point falls outside. Default: fit the points. */
  xDomain?: readonly [number, number];
  /** Show the chosen point's text under the chart (screens without their own readout). */
  readout?: boolean;
  testID?: string;
}) {
  const { text, colors } = useTheme();
  const [width, setWidth] = useState(0);
  // Also measure once the box exists, not only in onLayout: right after an in-app Light to Dark switch (the navigator
  // remounts every screen) onLayout sometimes never reached a freshly mounted chart, so width stayed 0 and the card
  // stayed an empty box until the next theme switch (8 Dec phone check).
  const box = useRef<ComponentRef<typeof View>>(null);
  const hasPoints = points.length > 0;
  useLayoutEffect(() => {
    box.current?.measure((_x, _y, w) => {
      if (w > 0) setWidth((old) => (old > 0 ? old : w));
    });
  }, [hasPoints]);
  const [active, setActive] = useState(Math.max(points.length - 1, 0));
  // A new resetKey (another exercise or time range) starts on its latest point again. Done here instead of remounting
  // with a new key, because a remount drops the measured width and the card blinks empty for a frame.
  const [shownKey, setShownKey] = useState(resetKey);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setActive(Math.max(points.length - 1, 0));
  }
  const last = points.length - 1;
  const current = Math.min(active, Math.max(last, 0));

  // Scrubbing: the responder is created once, so it calls the latest render's nearest-point picker through a ref.
  const [scrubbing, setScrubbing] = useState(false);
  const pickAt = useRef<(x: number) => void>(() => {});
  const live = useRef({ scrubbing: false, left: 0, hold: null as ReturnType<typeof setTimeout> | null });
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        live.current.left = e.nativeEvent.pageX - e.nativeEvent.locationX;
        pickAt.current(e.nativeEvent.locationX);
        live.current.hold = setTimeout(() => start(), 250);
      },
      onPanResponderMove: (_e, g) => {
        if (!live.current.scrubbing && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy)) start();
        if (live.current.scrubbing) pickAt.current(g.moveX - live.current.left);
      },
      // While scrubbing the page must not scroll away with the finger; before that, a vertical swipe still scrolls.
      onPanResponderTerminationRequest: () => !live.current.scrubbing,
      onPanResponderRelease: () => end(),
      onPanResponderTerminate: () => end(),
    }),
  ).current;
  function start() {
    live.current.scrubbing = true;
    setScrubbing(true);
  }
  function end() {
    if (live.current.hold) clearTimeout(live.current.hold);
    live.current = { ...live.current, scrubbing: false, hold: null };
    setScrubbing(false);
  }
  useEffect(() => () => {
    if (live.current.hold) clearTimeout(live.current.hold);
  }, []);

  if (points.length === 0) return null;

  const choose = (i: number) => {
    const next = Math.max(0, Math.min(last, i));
    if (next === current) return;
    setActive(next);
    onPick?.(next);
  };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [xMin, xMax] = xDomain ? [Math.min(xDomain[0], ...xs), Math.max(xDomain[1], ...xs)] : [Math.min(...xs), Math.max(...xs)];
  const rawMin = Math.min(...ys);
  const rawMax = Math.max(...ys);
  const spread = rawMax - rawMin || Math.max(rawMax * 0.1, 1);
  const yMin = rawMin - spread * 0.15;
  const yMax = rawMax + spread * 0.15;
  const px = (x: number) => (xMax === xMin ? (PAD.left + width - PAD.right) / 2 : PAD.left + ((x - xMin) / (xMax - xMin)) * (width - PAD.left - PAD.right));
  const py = (y: number) => PAD.top + (1 - (y - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');

  pickAt.current = (tapX: number) => {
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(px(p.x) - tapX) < Math.abs(px(points[best].x) - tapX)) best = i;
    });
    choose(best);
  };

  return (
    <View ref={box} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: H }} testID={testID}>
      {width > 0 ? (
        <View
          {...responder.panHandlers}
          testID={testID ? `${testID}-plot` : undefined}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${title}. ${points.length} ${points.length === 1 ? 'point' : 'points'}.`}
          accessibilityValue={{ text: points[current].label }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => choose(current + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        >
          <Svg width={width} height={H}>
            <Line x1={PAD.left} x2={width - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={colors.border} strokeWidth={2} />
            <Line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={H - PAD.bottom} stroke={colors.border} strokeWidth={2} />
            <SvgText x={PAD.left - 8} y={py(rawMax) + 4} fill={colors.text2} fontSize={12} textAnchor="end">{yLabel(rawMax)}</SvgText>
            {rawMax !== rawMin ? (
              <SvgText x={PAD.left - 8} y={py(rawMin) + 4} fill={colors.text2} fontSize={12} textAnchor="end">{yLabel(rawMin)}</SvgText>
            ) : null}
            <SvgText x={px(xMin)} y={H - 8} fill={colors.text2} fontSize={12} textAnchor={xMax === xMin ? 'middle' : 'start'}>{xLabel(xMin)}</SvgText>
            {xMax !== xMin ? <SvgText x={px(xMax)} y={H - 8} fill={colors.text2} fontSize={12} textAnchor="end">{xLabel(xMax)}</SvgText> : null}
            {scrubbing ? (
              <Line x1={px(points[current].x)} x2={px(points[current].x)} y1={PAD.top} y2={H - PAD.bottom} stroke={colors.text2} strokeWidth={1.5} strokeDasharray="4 4" />
            ) : null}
            <Path d={path} fill="none" stroke={colors.ink} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => (
              <Circle
                key={i}
                cx={px(p.x)}
                cy={py(p.y)}
                r={i === current ? 7 : 4.5}
                fill={i === current ? colors.brand : colors.bg}
                stroke={colors.ink}
                strokeWidth={i === current ? 3 : 2.5}
              />
            ))}
          </Svg>
        </View>
      ) : null}
      {readout && width > 0 ? (
        <Text style={text('caption')} accessibilityLiveRegion="polite" testID={testID ? `${testID}-readout` : undefined}>
          {points[current].label}
        </Text>
      ) : null}
    </View>
  );
}

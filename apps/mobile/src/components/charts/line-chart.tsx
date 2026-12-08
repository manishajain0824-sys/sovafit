import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { TIP_BAND, calloutBox, leftPadFor, splitPointLabel, textWidth } from '@/lib/chart-geometry';
import { useTheme } from '@/theme/use-theme';

export type ChartPoint = { x: number; y: number; label: string };

// The top TIP_BAND points hold the chosen point's value bubble, clear of the line and its dots.
const H = 220 + TIP_BAND;
const BASE_PAD = { top: 14 + TIP_BAND, right: 18, bottom: 30 };
const TICK_PX = 12;
const TIP_VALUE_PX = 15;
const TIP_DATE_PX = 12;
/** More points than this and only the chosen point gets a dot (90 outlined dots read as noise; owner, 8 Dec). */
const DENSE_POINTS = 30;

/**
 * The app's one time-series chart (Strength, Metrics), drawn with react-native-svg in `useTheme().colors`. Tap near a point
 * to pick it (a bubble over it shows its value and date); press and hold (or drag sideways) to scrub along the line, like Apple Health. A dense series draws the
 * line alone, with a dot only on the chosen point; `variant="bars"` draws one bar per day from zero (daily totals such
 * as steps). With a screen reader the chart is one adjustable element (swipe up or down to move between points) and reads the chosen point.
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
  variant = 'line',
  yTick,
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
  /** 'bars': one bar per point from zero, x in days (daily totals such as steps). Default: a line. */
  variant?: 'line' | 'bars';
  /** The y-axis labels, when shorter than `yLabel` (the bubble's text): "12.6k steps". Default: `yLabel`. */
  yTick?: (y: number) => string;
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
  // The value bubble over the chosen point: shown once the client touches the chart.
  const [tip, setTip] = useState(false);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setActive(Math.max(points.length - 1, 0));
    setTip(false);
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
  const bars = variant === 'bars';
  const tick = yTick ?? yLabel;
  const rawMax = Math.max(...ys);
  // Bars stand on zero, so the axis's lower label is 0.
  const rawMin = bars ? Math.min(0, ...ys) : Math.min(...ys);
  const spread = rawMax - rawMin || Math.max(rawMax * 0.1, 1);
  // Room on the left for the longest value label ("49.9 mL/kg/min" was cut off at a fixed 58).
  const PAD = { ...BASE_PAD, left: leftPadFor([tick(rawMax), tick(rawMin)], TICK_PX, width) };
  const yMin = bars ? rawMin : rawMin - spread * 0.15;
  const yMax = rawMax + spread * 0.15;
  // Bars get half a day of room at each end, so the first and last stay inside the axes.
  const [x0, x1] = bars ? [xMin - 0.5, xMax + 0.5] : [xMin, xMax];
  const plotW = width - PAD.left - PAD.right;
  const px = (x: number) => (x1 === x0 ? (PAD.left + width - PAD.right) / 2 : PAD.left + ((x - x0) / (x1 - x0)) * plotW);
  const barW = Math.max(1.5, Math.min(24, (plotW / Math.max(x1 - x0, 1)) * 0.7));
  const dense = points.length > DENSE_POINTS;
  const py = (y: number) => PAD.top + (1 - (y - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');

  pickAt.current = (tapX: number) => {
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(px(p.x) - tapX) < Math.abs(px(points[best].x) - tapX)) best = i;
    });
    setTip(true);
    choose(best);
  };
  const shown = points[current];
  // The bubble: the value as the axis writes it (short; a Strength label lists every set) and the label's date.
  const tipText = { value: yLabel(shown.y), date: splitPointLabel(shown.label).date };
  const tipW = Math.max(textWidth(tipText.value, TIP_VALUE_PX), textWidth(tipText.date, TIP_DATE_PX)) + 20;
  const tipBox = calloutBox(px(shown.x), Math.min(tipW, width - PAD.left - PAD.right), tipText.date ? 44 : 28, {
    left: PAD.left,
    right: width - PAD.right,
    top: 4,
  });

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
            <SvgText x={PAD.left - 8} y={py(rawMax) + 4} fill={colors.text2} fontSize={TICK_PX} textAnchor="end">{tick(rawMax)}</SvgText>
            {rawMax !== rawMin ? (
              <SvgText x={PAD.left - 8} y={py(rawMin) + 4} fill={colors.text2} fontSize={TICK_PX} textAnchor="end">{tick(rawMin)}</SvgText>
            ) : null}
            <SvgText x={px(xMin)} y={H - 8} fill={colors.text2} fontSize={TICK_PX} textAnchor={xMax === xMin ? 'middle' : 'start'}>{xLabel(xMin)}</SvgText>
            {xMax !== xMin ? <SvgText x={px(xMax)} y={H - 8} fill={colors.text2} fontSize={TICK_PX} textAnchor="end">{xLabel(xMax)}</SvgText> : null}
            {/* The guide joins the bubble to its point (and marks the point while scrubbing). */}
            {scrubbing || tip ? (
              <Line x1={px(shown.x)} x2={px(shown.x)} y1={tip ? tipBox.y + tipBox.height : PAD.top} y2={H - PAD.bottom} stroke={colors.text2} strokeWidth={1.5} strokeDasharray="4 4" />
            ) : null}
            {bars ? (
              points.map((p, i) => (
                <Rect
                  key={i}
                  x={px(p.x) - barW / 2}
                  y={py(Math.max(p.y, 0))}
                  width={barW}
                  height={Math.max(py(0) - py(Math.max(p.y, 0)), 1)}
                  rx={Math.min(barW / 2, 2)}
                  fill={i === current ? colors.brand : colors.ink}
                  fillOpacity={i === current ? 1 : 0.32}
                />
              ))
            ) : (
              <>
                <Path d={path} fill="none" stroke={colors.ink} strokeWidth={dense ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" />
                {points.map((p, i) =>
                  dense && i !== current ? null : (
                    <Circle
                      key={i}
                      cx={px(p.x)}
                      cy={py(p.y)}
                      r={i === current ? (dense ? 6 : 7) : 4.5}
                      fill={i === current ? colors.brand : colors.bg}
                      stroke={colors.ink}
                      strokeWidth={i === current ? 3 : 2.5}
                    />
                  ),
                )}
              </>
            )}
            {tip ? (
              <G testID={testID ? `${testID}-tip` : undefined}>
                <Rect x={tipBox.x} y={tipBox.y} width={tipBox.width} height={tipBox.height} rx={8} fill={colors.ink} />
                <SvgText x={tipBox.x + tipBox.width / 2} y={tipBox.y + 19} fill={colors.bg} fontSize={TIP_VALUE_PX} fontWeight="700" textAnchor="middle">{tipText.value}</SvgText>
                {tipText.date ? (
                  <SvgText x={tipBox.x + tipBox.width / 2} y={tipBox.y + 35} fill={colors.bg} fillOpacity={0.8} fontSize={TIP_DATE_PX} textAnchor="middle">{tipText.date}</SvgText>
                ) : null}
              </G>
            ) : null}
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

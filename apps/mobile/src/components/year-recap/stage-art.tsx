// The year recap's drawn objects (approved drawing v4): simple flat shapes in the recap's own ink, no new image files.
// Each one takes the room it is given (width × height) and the ink of the sky it sits on.
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';
import { stickerImage } from '@/lib/sticker-assets';
import { fontFamilyFor } from '@/theme/fonts';
import { RECAP_FIXED, type RecapInk } from '@/theme/year-recap-colours';

type Art = { width: number; height: number; ink: RecapInk };

/** Base camp: a mountain with snow and a copper flag. */
export function FlagArt({ width, height, ink }: Art) {
  return (
    <Svg width={width} height={height} viewBox="0 0 200 140" accessible={false}>
      <Polygon points="30,135 95,40 160,135" fill={ink.object} />
      <Polygon points="110,135 150,75 195,135" fill={ink.object} opacity={0.75} />
      <Polygon points="80,62 95,40 110,62 101,58 95,64 88,58" fill={ink.snow} />
      <Line x1={20} y1={135} x2={20} y2={70} stroke={ink.text} strokeWidth={3} strokeLinecap="round" />
      <Path d="M20 72 L48 80 L20 90 Z" fill={ink.copper} />
    </Svg>
  );
}

/** The trail: a ridge with one peak per month, its highest month in copper, and the month letters under it. */
export function RidgeArt({ width, height, ink, months, top }: Art & { months: readonly number[]; top: number }) {
  const max = Math.max(1, ...months);
  const step = width / months.length;
  const base = height - 22;
  const pts = [`0,${base}`];
  months.forEach((n, i) => pts.push(`${(i + 0.5) * step},${base - (n / max) * (base - 8)}`));
  pts.push(`${width},${base}`);
  const topX = (top + 0.5) * step;
  const topY = base - ((months[top] ?? 0) / max) * (base - 8);
  return (
    <View style={{ width, height }} accessible={false}>
      <Svg width={width} height={base}>
        <Polygon points={pts.join(' ')} fill={ink.object} />
        <Circle cx={topX} cy={Math.max(6, topY)} r={5} fill={ink.copper} />
      </Svg>
      <View style={styles.monthRow}>
        {'JFMAMJJASOND'.split('').map((m, i) => (
          <Text key={i} maxFontSizeMultiplier={1} numberOfLines={1} style={[styles.month, { width: step, color: i === top ? ink.accent : ink.text2 }]}>
            {m}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Steady pace: a cairn of stones, one per week of the longest run (at most 11 drawn). */
export function CairnArt({ width, height, ink, stones }: Art & { stones: number }) {
  const n = Math.max(1, Math.min(11, stones));
  const h = Math.min(18, (height - 10) / n);
  return (
    <Svg width={width} height={height} accessible={false}>
      {Array.from({ length: n }, (_, i) => {
        const w = 90 - (i * 60) / Math.max(1, n - 1);
        return <Rect key={i} x={width / 2 - w / 2} y={height - (i + 1) * h} width={w} height={h - 2} rx={(h - 2) / 2} fill={i % 2 === 0 ? ink.object : ink.copper} opacity={i % 2 === 0 ? 1 : 0.85} />;
      })}
    </Svg>
  );
}

/** Time on the mountain: one calendar tile per full day (at most 7), or a sun when under a day. */
export function DaysArt({ width, ink, days }: Omit<Art, 'height'> & { days: number }) {
  if (days < 1) {
    return (
      <Svg width={120} height={120} accessible={false}>
        <Circle cx={60} cy={60} r={30} fill={ink.copper} />
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return <Line key={i} x1={60 + Math.cos(a) * 40} y1={60 + Math.sin(a) * 40} x2={60 + Math.cos(a) * 52} y2={60 + Math.sin(a) * 52} stroke={ink.copper} strokeWidth={4} strokeLinecap="round" />;
        })}
      </Svg>
    );
  }
  const n = Math.min(7, days);
  const size = Math.min(44, (width - (n - 1) * 8) / n);
  return (
    <View style={styles.tiles} accessible={false}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ width: size, height: size * 1.05, borderRadius: 8, backgroundColor: i === 0 ? ink.object : ink.copper, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 4 }}>
          <View style={[styles.rings, { width: size * 0.6 }]}>
            <View style={[styles.ring, { backgroundColor: ink.text }]} />
            <View style={[styles.ring, { backgroundColor: ink.text }]} />
          </View>
          <Text allowFontScaling={false} style={[styles.tileNum, { fontSize: size * 0.38 }]}>{i + 1}</Text>
        </View>
      ))}
    </View>
  );
}

/** What you carried under two hippos: a backpack. */
export function PackArt({ width, height, ink }: Art) {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 160" accessible={false}>
      <Path d="M55 40 Q80 10 105 40" stroke={ink.text} strokeWidth={6} fill="none" strokeLinecap="round" />
      <Rect x={35} y={40} width={90} height={110} rx={26} fill={ink.object} />
      <Rect x={50} y={95} width={60} height={40} rx={12} fill={ink.copper} />
      <Line x1={80} y1={95} x2={80} y2={108} stroke={ink.snow} strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}

/** New heights: three peaks, each with a copper flag. */
export function PeaksArt({ width, height, ink }: Art) {
  return (
    <Svg width={width} height={height} viewBox="0 0 200 120" accessible={false}>
      <Polygon points="10,118 45,70 80,118" fill={ink.object} opacity={0.55} />
      <Polygon points="55,118 100,48 145,118" fill={ink.object} opacity={0.8} />
      <Polygon points="110,118 150,18 190,118" fill={ink.object} />
      {[
        [45, 70],
        [100, 48],
        [150, 18],
      ].map(([x, y]) => (
        <Path key={x} d={`M${x} ${y} L${x} ${(y ?? 0) - 16} L${(x ?? 0) + 11} ${(y ?? 0) - 12} L${x} ${(y ?? 0) - 8}`} stroke={ink.text} strokeWidth={1.5} fill={ink.copper} />
      ))}
    </Svg>
  );
}

/** Your go-to: a barbell with copper plates. */
export function BarbellArt({ width, ink }: Omit<Art, 'height'>) {
  return (
    <Svg width={width} height={90} viewBox="0 0 220 90" accessible={false}>
      <Rect x={8} y={42} width={204} height={6} rx={3} fill={ink.text} />
      <Rect x={30} y={15} width={14} height={60} rx={4} fill={ink.copper} />
      <Rect x={48} y={22} width={10} height={46} rx={3} fill={ink.object} />
      <Rect x={176} y={15} width={14} height={60} rx={4} fill={ink.copper} />
      <Rect x={162} y={22} width={10} height={46} rx={3} fill={ink.object} />
    </Svg>
  );
}

/** Trail finds: the first stickers of the year, fanned out (the app's own sticker art only). */
export function StickerFan({ keys, size }: { keys: readonly string[]; size: number }) {
  const shown = keys.map((k) => stickerImage(k, 'lg')).filter((s) => s !== null);
  const n = shown.length;
  return (
    <View style={{ width: size * 1.9, height: size * 1.2 }} accessible={false}>
      {shown.map((src, i) => {
        const off = i - (n - 1) / 2;
        return <Image key={i} source={src} style={{ position: 'absolute', left: size * 0.45 + off * size * 0.32, top: Math.abs(off) * size * 0.08, width: size, height: size, transform: [{ rotate: `${off * 9}deg` }], zIndex: n - Math.abs(Math.round(off)) }} resizeMode="contain" />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: 'row', height: 22, alignItems: 'center' },
  month: { textAlign: 'center', fontSize: 11, fontFamily: fontFamilyFor('sans', 800) },
  tiles: { flexDirection: 'row', gap: 8, justifyContent: 'center' },
  rings: { position: 'absolute', top: -4, flexDirection: 'row', justifyContent: 'space-between' },
  ring: { width: 4, height: 9, borderRadius: 2 },
  tileNum: { color: RECAP_FIXED.white, fontFamily: fontFamilyFor('sans', 800) },
});

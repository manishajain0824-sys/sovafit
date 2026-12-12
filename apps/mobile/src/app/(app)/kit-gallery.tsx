import { Redirect, useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { surface } from '@caltracker/design-tokens';
import { Card, DeltaPill, GlowBackdrop, IconBadge, NavTile, SectionHeader, StatTile } from '@/components/kit';
import { useKit } from '@/components/kit/use-kit';

/**
 * Dev-only gallery of the shared kit (design-system-unification PR 1): every component and variant in the current theme,
 * for hand checks and screenshots. Not in release builds: it redirects away, and no screen links to it. Open it with
 * `sovafit://kit-gallery` (or the dev menu) on a dev build.
 */
export default function KitGalleryScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Gallery />;
}

function Gallery() {
  const { scheme, space, text, colors, feature } = useKit();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const back = () => router.back();
  return (
    <View style={{ flex: 1, backgroundColor: surface[scheme].page }}>
      <GlowBackdrop />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + space[4], paddingBottom: insets.bottom + space[8], paddingHorizontal: space[4], gap: space[6], width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[text('caption'), { color: colors.copperText }]}>‹ Back</Text>
        </Pressable>
        <Text style={[text('screenTitle'), { color: colors.text }]}>Kit gallery</Text>

        <Section title="SectionHeader">
          <Card>
            <SectionHeader icon="chart" overline="Body weight" meta="3 months" onPress={back} />
            <SectionHeader title="Personal bests" pill={{ kind: 'up', label: '2.5 kg' }} />
            <SectionHeader title="Consistency" meta="4 of 5" />
          </Card>
        </Section>

        <Section title="Card: card, feature, inset, selected">
          <Card>
            <SectionHeader overline="Standard card" />
            <Text style={[text('body'), { color: colors.text }]}>Warm hairline edge and a soft low shadow.</Text>
          </Card>
          <Card variant="feature">
            <Text style={[text('caption'), { color: feature.copperText }]}>FEATURE CARD</Text>
            <Text style={[text('sectionHeading'), { color: feature.text }]}>This week</Text>
            <Text style={[text('body'), { color: feature.text2 }]}>The screen's one charcoal hero card, copper edge.</Text>
          </Card>
          <Card edge="selected">
            <Text style={[text('body'), { color: colors.text }]}>Selected: copper 1.5 px edge and tint.</Text>
          </Card>
          <Card variant="inset">
            <Text style={[text('body'), { color: colors.text }]}>Inset tile (radius 14).</Text>
          </Card>
        </Section>

        <Section title="IconBadge">
          <View style={{ flexDirection: 'row', gap: space[4], alignItems: 'center' }}>
            <IconBadge name="chart" />
            <IconBadge name="calendar" />
            <IconBadge name="trophy" />
            <IconBadge name="scale" inline />
            <IconBadge name="trophy" inline />
          </View>
        </Section>

        <Section title="StatTile">
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <StatTile icon="calendar" value="12" label="Workouts" />
            <StatTile icon="scale" value="82.4" unit="kg" label="Weight" />
          </View>
        </Section>

        <Section title="NavTile">
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <NavTile icon="chart" title="Strength" summary="Squat up 5 kg" onPress={back} />
            <NavTile icon="trophy" title="Bests" summary="3 new this month" onPress={back} />
          </View>
        </Section>

        <Section title="DeltaPill">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            <DeltaPill kind="up" label="4.2%" />
            <DeltaPill kind="down" label="1.1%" />
            <DeltaPill kind="down" label="0.6 kg" good />
            <DeltaPill kind="same" label="Same" />
            <DeltaPill kind="first" label="First time" />
          </View>
        </Section>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors, space, text } = useKit();
  return (
    <View style={{ gap: space[3] }}>
      <Text style={[text('caption'), { color: colors.text2 }]}>{title}</Text>
      {children}
    </View>
  );
}

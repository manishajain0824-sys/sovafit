import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useNavigation, useRoute, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DEFAULT_MEALS,
  IsoDateSchema,
  foodErrorMessage,
  foodLoadErrorMessage,
  localToday,
  microRows,
  microText,
  nutrientsForServings,
  parseFoodAmount,
  defaultAmountFor,
  hasOwnServing,
  packetServing,
  servingChoices,
  suggestedMealForDate,
  amountText,
  startingAmount,
  type CommunityReportReason,
  type DefaultMeal,
  type LoggableFood,
  type ServingOption,
  foodSourceLine,
  creditParts,
  canEditCustomFood,
  itemTooLarge,
  customFoodLabel,
} from '@caltracker/shared';
import { FoodGroup, FoodHero, FoodSectionLabel, FoodSkeleton } from '@/components/food/food-ui';
import { fontFamilyFor } from '@/theme/fonts';
import { AddToCard } from '@/components/food/add-to-card';
import { AccentCard, ChoiceRow, CommunityHero, FlagIcon, LinkLine, ReportSheet } from '@/components/food/community-ui';
import { AmountPicker } from '@/components/food/amount-picker';
import { PacketServingField } from '@/components/food/packet-serving-field';
import { listWrites } from '@/lib/list-writes';
import { heartNow } from '@/lib/heart-now';
import { readSavedServing, saveServing } from '@/lib/food-items-api';
import { font, foodText } from '@/components/food/food-type';
import { HeartIcon } from '@/components/food/icons';
import { Button, ErrorText, Screen, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { painterCardStyle } from '@/components/ui/painter-style';
import { sendFoodAdd, type FoodAdd } from '@/lib/add-food-flow';
import type { AddedFood } from '@/lib/added-food';
import { FoodCallError, addFoodToMeal, fetchCustomFood, fetchFavouriteOf, fetchMealRefs, isMealGone, openFood, removeFavourite, reportCommunityFood, saveFavourite } from '@/lib/food-items-api';
import { landsOnFood, leaveAddedLine, leaveFailedLine, lineTicket } from '@/lib/food-added-line';
import { getPickedFood, takeScannedNote } from '@/lib/food-pick';
import { tapHaptic } from '@/lib/log-notifications';
import { setPendingIngredient } from '@/lib/recipe-draft';
import { editMealFor, getFoodTarget } from '@/lib/food-target';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * One food: serving chips, amount (half steps; 10 for g and ml) and the numbers for that amount as they change. Opened from Add a meal, the
 * button reads "Add to Lunch" (the meal and day chosen there) and adds at once; otherwise "Add to" opens the Breakfast / Lunch /
 * Dinner / Snack card (time of day preselected). Recents start at the serving and amount last used. A failed add says so
 * and offers Try again; a repeat can't add the food twice (the add carries a key).
 * Opened with a picked food (My foods, Recents) or `?fdcId=` (a USDA hit, opened and saved on the server first).
 * A food someone shared ("Added by the community") has its own page: the calories, Amount and Meal, a reminder to check the
 * pack, and "Report wrong".
 */
export default function FoodDetailScreen() {
  const { scheme } = useTheme();
  const router = useRouter();
  const navigation = useNavigation();
  const screenKey = useRoute().key;
  const food = useFood();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ fdcId?: string; day?: string; pick?: string; meal?: string }>();
  const [today] = useState(() => localToday());
  // The meal and day picked on Add a meal (null when opened from anywhere else).
  const [target] = useState(() => getFoodTarget());
  // The meal this food goes to: the one tapped here, the one it was opened for, or (a shared food) the time of day's.
  const [byTime] = useState(() => suggestedMealForDate(new Date()));
  const [chosenMeal, setChosenMeal] = useState<DefaultMeal | null>(() => DEFAULT_MEALS.find((m) => m === params.meal) ?? null);
  const dayParam = IsoDateSchema.safeParse(params.day).success && params.day ? params.day : target?.day;
  const day = dayParam && dayParam <= today ? dayParam : today;

  // A scanned food is still being saved to Saved > Foods when this opens: the line keeps its place and shows once it is (gone if it isn't).
  const [scanned] = useState(takeScannedNote);
  const [scannedSaved, setScannedSaved] = useState<boolean | null>(scanned ? null : false);
  useEffect(() => {
    let alive = true;
    void scanned?.then((kept) => alive && setScannedSaved(kept));
    return () => {
      alive = false;
    };
  }, [scanned]);
  const [item, setItem] = useState<LoggableFood | null>(() => (params.fdcId ? null : getPickedFood()));
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!params.fdcId) return;
    setLoadError(null);
    openFood(params.fdcId).then(setItem, (e: unknown) => setLoadError(foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal)));
  }, [params.fdcId]);
  useEffect(load, [load]);

  // After Edit food: when this screen is shown again, read the food anew (new name and numbers, new version for Add); a deleted
  // food closes this screen too. Only after a trip to Edit food, so the first focus costs nothing.
  const editing = useRef(false);
  const foodIdRef = useRef<string | null>(null);
  foodIdRef.current = item?.foodId ?? null;
  useFocusEffect(
    useCallback(() => {
      if (!editing.current) return;
      editing.current = false;
      const id = foodIdRef.current;
      if (!id) return;
      let alive = true;
      fetchCustomFood(id).then(
        (f) => {
          if (!alive) return;
          if (!f) router.back();
          else setItem((old) => (old ? { ...f, last: old.last } : f));
        },
        () => undefined,
      );
      return () => {
        alive = false;
      };
    }, [router]),
  );

  // A food with no serving of its own starts on 100 g: the packet weight typed in once becomes its first serving (saved to the account).
  const [packetGrams, setPacketGrams] = useState<number | null>(null);
  const packet = useMemo(() => packetServing(packetGrams), [packetGrams]);
  const noOwnServing = !!item && !hasOwnServing(item.snapshot.servings);
  const itemVersion = item?.versionId ?? null;
  useEffect(() => {
    if (!itemVersion) return;
    let alive = true;
    void readSavedServing(itemVersion).then((g) => alive && g !== null && setPacketGrams(g)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [itemVersion]);
  const choices = useMemo(() => (item ? [...(packet ? [packet] : []), ...servingChoices(item.snapshot.servings)] : []), [item, packet]);
  const [servingLabel, setServingLabel] = useState<string | null>(null);
  const serving = choices.find((c) => c.label === servingLabel) ?? choices[0] ?? null;
  const [quantityText, setQuantityText] = useState(amountText(1));
  // Recents open at the serving and amount last used (once, when the food is there).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !item) return;
    started.current = true;
    const s = startingAmount(choices, item.last);
    if (s.servingLabel) setServingLabel(s.servingLabel);
    // No last amount: start at the first serving's own sensible amount (100 for grams, 1 for a cup or a piece).
    setQuantityText(amountText(s.servingLabel ? s.quantity : defaultAmountFor(choices[0]?.label ?? '')));
  }, [item, choices]);
  // The packet serving, once saved, is what the screen starts on (unless a recent log says otherwise).
  const packetStarted = useRef(false);
  useEffect(() => {
    if (!packet || packetStarted.current || !started.current) return;
    packetStarted.current = true;
    // Last logged at the packet: start at that amount (the packet chip was not in the list yet when the amount was first set).
    if (item?.last?.servingLabel.toLowerCase() === packet.label.toLowerCase()) {
      setServingLabel(packet.label);
      setQuantityText(amountText(item.last.quantity));
      return;
    }
    if (item?.last && item.last.servingLabel !== 'g' && item.last.servingLabel !== '100 g') return;
    setServingLabel(packet.label);
    setQuantityText(amountText(1));
  }, [packet, item]);
  // Saved first: only once the account has the serving does the chip appear (otherwise the next Add would be refused).
  async function savePacket(grams: number) {
    if (!item) return;
    const p = packetServing(grams);
    if (!p) return;
    try {
      await saveServing(item.versionId, p.label, p.grams);
    } catch (e) {
      setError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
      return;
    }
    setError(null);
    setPacketGrams(p.grams);
    packetStarted.current = true;
    setServingLabel(p.label);
    setQuantityText(amountText(1));
  }
  const quantity = parseFoodAmount(quantityText, serving?.grams ?? 0);
  const shown = item && serving && quantity !== null ? nutrientsForServings(item.snapshot, serving, quantity) : null;

  const [cardOpen, setCardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // A second tap before the first add returns is ignored (state would still read false until the next render).
  const adding = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // One key per add, kept for Try again; a different serving or amount is a different add.
  const lastAdd = useRef<{ for: string; add: FoodAdd } | null>(null);
  const lastType = useRef<DefaultMeal | null>(null);

  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  // The heart: a favourite is pinned on Add food with the serving and amount shown now (a tap on it adds that).
  const [fav, setFav] = useState(false);
  const [favBusy, setFavBusy] = useState(false);
  const [favError, setFavError] = useState(false);
  // Once the heart is tapped, a late answer from the first fetch must not overwrite it.
  const favTouched = useRef(false);
  const versionId = item?.versionId ?? null;
  useEffect(() => {
    if (!me || !versionId) return;
    let alive = true;
    fetchFavouriteOf(me, versionId).then((f) => alive && !favTouched.current && setFav(f !== null), () => undefined);
    return () => {
      alive = false;
    };
  }, [me, versionId]);
  async function toggleFav() {
    if (!me || !item || !serving || quantity === null || favBusy) return;
    favTouched.current = true;
    setFavBusy(true);
    setFavError(false);
    // The heart changes at the tap, as on the lists; a save that fails puts it back and says so.
    const ok = await heartNow(fav, setFav, (on) =>
      on ? listWrites.track(saveFavourite(me, item.versionId, serving.label, quantity)) : listWrites.track(removeFavourite(me, item.versionId)),
    );
    if (!ok) setFavError(true);
    setFavBusy(false);
  }

  async function add(type: DefaultMeal) {
    if (!item || !serving || quantity === null || !me || !workspaceId || adding.current) return;
    adding.current = true;
    lastType.current = type;
    setBusy(true);
    setError(null);
    const what = `${item.versionId}|${serving.label}|${quantity}`;
    // False on "Try again": the add that failed may have reached the server all the same.
    const before = lastAdd.current?.for === what ? lastAdd.current.add : null;
    const firstTry = before === null;
    const line = { versionId: item.versionId, servingLabel: serving.label, quantity, key: before?.item.key ?? randomUUID() };
    const asked: FoodAdd = before?.meal === type && before.day === day ? before : { food: item.snapshot.name, item: line, meal: type, day, sentTo: null };
    lastAdd.current = { for: what, add: asked };
    // Read now: once this screen is closed it can't tell any more.
    const fromFood = landsOnFood(navigation.getState());
    const ticket = lineTicket();
    // A picture of the food as it is now: the amount on screen may change while the add is on its way.
    const n = nutrientsForServings(item.snapshot, serving, quantity);
    const logged: AddedFood['food'] = { name: item.snapshot.name, macros: { calories: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat } };
    try {
      const sentTo: AddedFood['target'][] = [];
      const mealId = await sendFoodAdd(
        {
          workspaceId,
          mealRefs: (d) => fetchMealRefs(me, workspaceId, d),
          add: (to, sent) => {
            sentTo.push(to);
            return addFoodToMeal(to, sent);
          },
          isTransient: (e) => e instanceof FoodCallError && e.offline,
          isGone: isMealGone,
          newId: randomUUID,
        },
        asked,
      );
      setCardOpen(false);
      tapHaptic();
      // The food goes into its day first, so Food shows it at once; the day is read again behind it. After a retry the
      // first try may have landed too (its food could already be in the day), so that one waits for the read.
      const [to] = sentTo;
      const put = firstTry && sentTo.length === 1 && !!to && !!food?.putAddedFood(day, { mealId, target: to, food: logged });
      if (!put) await food?.loadDay(day);
      // Closed while it said "Adding…": the food is in, and there is nothing left to close (dismissAll would close whatever
      // was opened since) or to say on Food.
      if (!navigation.isFocused()) return;
      // Added from Edit meal's "+ Add food": back to that screen (its typing is kept). Anything else: back to where the add
      // was started (MJ, 24 Dec), with "Added … to Lunch." and Undo when that is Food. Tapping the meal there edits it.
      if (editMealFor(type, day) === mealId) router.dismissTo({ pathname: '/food/meal', params: { id: mealId, day: day } });
      else {
        if (fromFood) leaveAddedLine({ food: item.snapshot.name, mealId, key: asked.item.key, meal: type, day });
        router.dismissAll();
      }
    } catch (e) {
      setCardOpen(false);
      // Closed while it said "Adding…": Food says it, with Try again (MJ, 24 Dec). Still open: the message is here.
      const open = navigation.getState()?.routes.some((r) => r.key === screenKey);
      if (!open && fromFood) leaveFailedLine({ failed: asked, userId: me, workspaceId }, ticket);
      setError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  const title = item?.snapshot.name ?? 'Food';
  const community = item?.source === 'community';
  const goesTo = chosenMeal ?? target?.meal ?? (community ? byTime : null);
  const [amountOpen, setAmountOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  async function report(reason: CommunityReportReason): Promise<string | null> {
    if (!item) return null;
    try {
      await reportCommunityFood(item.versionId, reason);
      setReporting(false);
      setReported(true);
      return null;
    } catch (e) {
      const known = e instanceof FoodCallError ? e : null;
      return known?.hint ?? (known?.noSignal ? foodErrorMessage(null, true) : "Couldn't send the report. Try again.");
    }
  }
  // The database refuses an item over 10,000 kcal (about 1.1 kg of oil), though the amount box allows 5,000 g.
  const tooLarge = !!shown && itemTooLarge(shown.kcal);
  const canAdd = !!item && !!serving && quantity !== null && !busy && !tooLarge;
  // Picking an ingredient for my own recipe: the button adds this food, serving and amount to the recipe and goes back to it
  // (Add food and this screen are the two sheets above the recipe).
  const picking = params.pick === 'recipe';
  function addToRecipe() {
    if (!item || !serving || quantity === null) return;
    // A recipe is read by others, who do not have this person's saved packet: store it as plain grams.
    const isPacket = !!packet && serving.label === packet.label;
    setPendingIngredient({
      foodVersionId: item.versionId,
      snapshot: item.snapshot,
      servingLabel: isPacket ? 'g' : serving.label,
      quantity: isPacket ? Math.round(quantity * serving.grams * 100) / 100 : quantity,
    });
    router.dismiss(2);
  }
  const amountPicker = (serving: ServingOption) => (
    <AmountPicker choices={choices} serving={serving} onServing={(s) => { setServingLabel(s.label); setQuantityText(amountText(defaultAmountFor(s.label))); }} quantityText={quantityText} onQuantityText={setQuantityText} quantity={quantity} />
  );
  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
            {title}
          </Text>
          {item && serving && !community ? (
            <Pressable
              onPress={() => void toggleFav()}
              disabled={favBusy || quantity === null}
              accessibilityRole="button"
              accessibilityLabel={fav ? 'Remove from favorites' : 'Add to favorites'}
              accessibilityState={{ selected: fav }}
              testID="food-fav-toggle"
              hitSlop={4}
              style={({ pressed }) => [styles.heart, pressed && { opacity: pressedOpacity }]}
            >
              <HeartIcon filled={fav} />
            </Pressable>
          ) : null}
          <CloseButton testID="food-detail-close" onPress={() => router.back()} />
        </View>
      }
      footer={
        <View style={styles.footer}>
          {tooLarge ? (
            <ErrorText testID="food-amount-too-large" code="food_add_failed">
              That's more than one item can hold (over 10,000 kcal). Try a smaller amount.
            </ErrorText>
          ) : null}
          {error ? (
            <View style={styles.errorRow}>
              <ErrorText testID="food-add-error" code="food_add_failed">
                {error}
              </ErrorText>
              <Button title="Try again" onPress={() => lastType.current && void add(lastType.current)} disabled={busy} testID="food-add-retry" />
            </View>
          ) : null}
          <Button
            title={picking ? 'Add to recipe' : busy ? 'Adding…' : goesTo ? `Add to ${goesTo}` : 'Add to'}
            onPress={() => (picking ? addToRecipe() : goesTo ? void add(goesTo) : setCardOpen(true))}
            disabled={!canAdd}
            testID="food-add-to"
          />
        </View>
      }
    >
      {scannedSaved !== false && item && !community ? (
        <Text
          style={[font(700, 13), { color: palette.copperText }, !scannedSaved && styles.unseen]}
          accessibilityElementsHidden={!scannedSaved}
          importantForAccessibility={scannedSaved ? 'auto' : 'no-hide-descendants'}
          testID={scannedSaved ? 'food-scanned-saved' : undefined}
        >
          {'✓ Saved to Saved > Foods'}
        </Text>
      ) : null}
      {loadError ? (
        <View style={styles.center}>
          <ErrorText testID="food-detail-error" code="food_open_failed">
            {loadError}
          </ErrorText>
          <Button title="Try again" onPress={load} testID="food-detail-retry" />
        </View>
      ) : !item || !serving ? (
        <View style={styles.center} testID="food-detail-loading">
          <View style={styles.skeletonWide}>
            <FoodSkeleton rows={3} />
          </View>
          <Text style={[font(500, 14), foodText.muted]}>Opening food…</Text>
        </View>
      ) : community ? (
        <>
          <CommunityHero
            scheme={scheme}
            kcal={shown ? String(shown.kcal) : '—'}
            grams={quantity !== null ? `${Math.round(serving.grams * quantity * 10) / 10} g` : null}
            macros={[
              ['Protein', shown ? `${shown.protein} g` : '—'],
              ['Carbs', shown ? `${shown.carbs} g` : '—'],
              ['Fat', shown ? `${shown.fat} g` : '—'],
            ]}
          />
          <View style={painterCardStyle('l1', scheme)}>
            <ChoiceRow label="Amount" value={quantity !== null ? `${Math.round(serving.grams * quantity * 10) / 10} g` : 'Choose'} expanded={amountOpen} onPress={() => setAmountOpen((o) => !o)} testID="food-amount-row" line={false} />
            {picking ? null : <ChoiceRow label="Meal" value={goesTo ?? byTime} onPress={() => setCardOpen(true)} testID="food-meal-row" line />}
          </View>
          {amountOpen ? (
            <>
              {noOwnServing && !packet ? <PacketServingField onSave={(g) => void savePacket(g)} /> : null}
              {amountPicker(serving)}
            </>
          ) : null}
          <AccentCard scheme={scheme} title="Check it against your pack" line="Someone typed this in. It can be wrong." testID="food-community-note" />
          {reported ? (
            <Text style={[font(700, 15), foodText.muted, styles.reported]} accessibilityLiveRegion="polite" testID="food-reported">
              Report sent. Thank you.
            </Text>
          ) : (
            <LinkLine title="Report wrong" icon={<FlagIcon />} onPress={() => setReporting(true)} testID="food-report" />
          )}
        </>
      ) : (
        <>
          {favError ? (
            <ErrorText testID="food-fav-error" code="form_save_failed">
              Couldn't update favorites. Please try again.
            </ErrorText>
          ) : null}
          {item.snapshot.brand ? <Text style={[font(500, 15), foodText.muted]}>{item.snapshot.brand}</Text> : null}
          <FoodHero style={styles.card}>
            <Text style={[font(800, 32), styles.kcal]} testID="food-kcal">
              {shown ? `${shown.kcal} kcal` : '— kcal'}
            </Text>
            {shown && quantity !== null && (noOwnServing || packet) ? (
              <Text style={[font(700, 13), foodText.muted]} testID="food-basis">
                for {Math.round(serving.grams * quantity * 10) / 10} g
              </Text>
            ) : null}
            <View style={styles.macros}>
              {(
                [
                  ['Protein', shown?.protein],
                  ['Carbs', shown?.carbs],
                  ['Fat', shown?.fat],
                ] as const
              ).map(([label, v]) => (
                <View key={label} style={styles.macro}>
                  <Text style={font(800, 18)}>{v === undefined ? '—' : `${v} g`}</Text>
                  <Text style={[font(500, 13), foodText.muted]}>{label}</Text>
                </View>
              ))}
            </View>
          </FoodHero>
          {noOwnServing && !packet ? <PacketServingField onSave={(g) => void savePacket(g)} /> : null}
          {amountPicker(serving)}
          {shown ? (
            <View style={styles.micros} testID="food-micros">
              <FoodSectionLabel>Nutrition</FoodSectionLabel>
              <FoodGroup>
                {microRows(shown, true).map((r) => (
                  <View key={r.key} style={styles.microRow}>
                    <Text style={font(500, 15)}>{r.label}</Text>
                    <Text style={font(700, 15)}>{r.known ? microText(r.value, r.unit) : '—'}</Text>
                  </View>
                ))}
              </FoodGroup>
            </View>
          ) : null}
          {foodSourceLine(item.source, item.attribution) ? <SourceLine line={foodSourceLine(item.source, item.attribution) ?? ''} /> : null}
          {canEditCustomFood(item, me) && item.foodId ? (
            <View style={styles.ownRow} testID="food-detail-own">
              <Text style={[font(500, 14), foodText.muted, styles.flex]}>{customFoodLabel(item, me)}</Text>
              <TextButton title="Edit food" testID="food-detail-edit" onPress={() => {
                  editing.current = true;
                  router.push({ pathname: '/food/custom', params: { edit: item.foodId ?? '' } });
                }} />
            </View>
          ) : null}
        </>
      )}
      <AddToCard
        visible={cardOpen}
        suggested={goesTo ?? byTime}
        disabled={busy}
        // A shared food's Meal row only chooses; everywhere else a tap on a meal adds.
        onPick={(m) => {
          if (!community) return void add(m);
          setChosenMeal(m);
          setCardOpen(false);
        }}
        onClose={() => setCardOpen(false)}
      />
      {community ? <ReportSheet visible={reporting} scheme={scheme} onClose={() => setReporting(false)} onSend={report} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  unseen: { opacity: 0 },
  ownRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  licenceLink: { textDecorationLine: 'underline', color: palette.text },
  licenceTap: { minHeight: 44, justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  heart: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  errorRow: { gap: 8 },
  reported: { textAlign: 'center', paddingVertical: 12 },
  footer: { gap: 8 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  card: { gap: 12 },
  // The key number in the serif (rule 27).
  kcal: { fontFamily: fontFamilyFor('serif', 700), lineHeight: 38 },
  skeletonWide: { alignSelf: 'stretch' },
  macros: { flexDirection: 'row', gap: 24 },
  macro: { gap: 2 },
  micros: { gap: 6 },
  microRow: { minHeight: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});

/** The credit line; when it names the OGL v3 licence, the name is underlined and the whole line (at least 44 px tall) opens the licence page. */
function SourceLine({ line }: { line: string }) {
  const parts = creditParts(line);
  const href = parts.find((p) => p.href)?.href;
  const text = (
    <Text style={[font(500, 12), foodText.muted]} testID="food-source">
      {parts.map((p, i) => (p.href ? <Text key={i} style={styles.licenceLink}>{p.text}</Text> : p.text))}
    </Text>
  );
  if (!href) return text;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Open Government Licence v3.0, opens the licence page"
      style={styles.licenceTap}
      onPress={() => void Linking.openURL(href).catch(() => undefined)}
      testID="food-source-link"
    >
      {text}
    </Pressable>
  );
}

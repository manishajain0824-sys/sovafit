import { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { shoppingListText, shoppingSummary, shoppingWeekLabel } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { ShareIcon } from '@/components/food/icons';
import { AddItemRow, AddItemsSheet, ItemSheet, ListChip, ListNameSheet, ShoppingRowView } from '@/components/food/shopping-parts';
import { Button, ErrorText, Screen, Skeleton, Toast } from '@/components/ui';
import { MenuSheet } from '@/components/ui/menu-sheet';
import { BackButton } from '@/components/ui/nav-buttons';
import { isLargeText } from '@/lib/large-text';
import type { ShoppingRow } from '@/lib/shopping-logic';
import { useShoppingList } from '@/lib/use-shopping-list';
import { palette, radius, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const FOOTNOTE = 'Plan items come from your recipes, for one person. Your own items stay until you remove them.';

/**
 * Shopping list (nutrition screen 6, mockup v17): the week's plan list (worked out from the meal plan, ticks saved to the
 * client's account), the recipes the client added, the client's own lists, Add items, and Share list as plain text. Client-only: a coach never sees it.
 */
export default function ShoppingListScreen() {
  const { lift, scheme } = useTheme();
  // Mockup v17: the list cards keep their 1 px line in Dark too (Dark cards are otherwise tonal, without one).
  const card = [styles.card, lift(), scheme === 'dark' && styles.cardLine];
  const s = useShoppingList();
  const large = isLargeText(useWindowDimensions().fontScale);
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<ShoppingRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const week = shoppingWeekLabel(s.monday);
  const ownList = s.lists.find((l) => l.id === s.selected) ?? null;
  const onPlan = s.selected === 'plan';
  const toBuy = s.rows.toBuy.length;
  const summary = shoppingSummary(s.rows.total, toBuy);
  const ready = s.status === 'ready';
  /** Own items (amount, remove) and lines with an added recipe (take the recipe off) have a sheet. */
  const opens = (r: ShoppingRow) => (r.own || r.added ? () => setOpen(r) : undefined);
  const failText = (ok: boolean) => (ok ? null : (s.lastError() ?? "Couldn't save that change. Please try again."));

  const share = () => {
    const rows = [...s.rows.toBuy, ...s.rows.have].map((r) => ({ name: r.name, amount: r.amount, checked: r.checked }));
    void Share.share({ message: shoppingListText(ownList?.name ?? 'Plan list', onPlan ? week : null, rows) });
  };
  const confirmDelete = () => {
    if (!ownList) return;
    Alert.alert(`Delete “${ownList.name}”?`, 'The list and its items are removed. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete list', style: 'destructive', onPress: () => void s.deleteList(ownList.id).then((ok) => ok && setToast('List deleted')) },
    ]);
  };

  return (
    <Screen
      toast={<Toast message={toast} onHide={() => setToast(null)} testID="shopping-toast" />}
      footerLine={false}
      footer={
        ready ? (
          <Button
            title="Share list"
            icon={<ShareIcon size={20} color={palette.onPrimary} />}
            iconBefore
            ariaDisabled={s.rows.total === 0}
            ariaHint={s.rows.total === 0 ? 'Add an item first.' : undefined}
            onPress={share}
            testID="shopping-share"
          />
        ) : undefined
      }
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void s.reload().finally(() => setRefreshing(false));
      }}
    >
      <View style={styles.page}>
        <View style={styles.header}>
          <BackButton testID="shopping-back" accessibilityLabel="Back" fallback="/meal-plan" />
          <Text style={[foodText.title, styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="shopping-title">
            Shopping list
          </Text>
        </View>

        {s.status === 'loading' ? (
          <View style={styles.page} testID="shopping-loading" accessibilityLabel="Loading your shopping list">
            <Skeleton width="80%" height={14} />
            <View style={styles.chipRow}>
              <Skeleton width={104} height={36} radius={radius.pill} />
              <Skeleton width={128} height={36} radius={radius.pill} />
              <Skeleton width={96} height={36} radius={radius.pill} />
            </View>
            <Skeleton height={48} radius={16} />
            <View style={card}>
              {[0, 1, 2, 3].map((n) => (
                <View key={n} style={[styles.skelRow, n > 0 && styles.hairTop]}>
                  <Skeleton width={26} height={26} radius={8} />
                  <View style={styles.skelText}>
                    <Skeleton width="60%" height={15} />
                    <Skeleton width="40%" height={12} />
                  </View>
                  <Skeleton width={44} height={15} />
                </View>
              ))}
            </View>
          </View>
        ) : !ready ? (
          <View style={styles.page} testID="shopping-failed">
            <ErrorText code="shopping_list_load_failed" testID="shopping-load-error">
              {s.status === 'offline' ? 'No signal. Check your connection and try again.' : undefined}
            </ErrorText>
            <Button title="Try again" variant="secondary" onPress={() => void s.reload()} testID="shopping-retry" />
          </View>
        ) : (
          <>
            {s.offline ? (
              <Text style={[font(700, 13), foodText.muted]} testID="shopping-offline">
                Changes can't be saved until you're back online.
              </Text>
            ) : null}
            <Text style={[font(500, 13), foodText.muted]} testID="shopping-summary">
              {onPlan ? `For ${week} · ${summary}` : summary}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={styles.chipScroll}>
              <ListChip label="Plan list" on={onPlan} onPress={() => s.select('plan')} testID="shopping-list-plan" />
              {s.lists.map((l) => {
                const on = l.id === s.selected;
                return (
                  <ListChip
                    key={l.id}
                    label={l.name ?? ''}
                    on={on}
                    onPress={() => (on ? setMenu(true) : s.select(l.id))}
                    onLongPress={() => {
                      s.select(l.id);
                      setMenu(true);
                    }}
                    hint={on ? 'Rename or delete this list' : undefined}
                    testID={`shopping-list-${l.id}`}
                  />
                );
              })}
              <ListChip label="New list" add onPress={() => setNaming('new')} testID="shopping-new-list" />
            </ScrollView>
            <AddItemRow onPress={() => setAdding(true)} />
            {s.error ? (
              <ErrorText code="shopping_list_save_failed" testID="shopping-error">
                {s.error}
              </ErrorText>
            ) : null}

            <Text style={[font(700, 16)]} accessibilityRole="header">
              To buy
            </Text>
            {toBuy === 0 ? (
              <Text style={[font(500, 15), foodText.muted]} testID="shopping-empty">
                {s.rows.total > 0 ? 'Everything is bought.' : onPlan ? (s.hasPlan ? 'Nothing to buy from your plan this week. Add your own items above.' : 'No meal plan this week. Add your own items above.') : 'This list is empty. Add an item above.'}
              </Text>
            ) : (
              <View style={card} testID="shopping-to-buy">
                {s.rows.toBuy.map((r, i) => (
                  <ShoppingRowView key={r.key} row={r} first={i === 0} wrap={large} large={large} onToggle={() => void s.toggle(r)} onOpen={opens(r)} />
                ))}
              </View>
            )}
            {s.rows.have.length ? (
              <>
                <Text style={[font(700, 16), styles.sec]} accessibilityRole="header">
                  Already have
                </Text>
                <View style={card} testID="shopping-have">
                  {s.rows.have.map((r, i) => (
                    <ShoppingRowView key={r.key} row={r} first={i === 0} wrap={large} large={large} onToggle={() => void s.toggle(r)} onOpen={opens(r)} />
                  ))}
                </View>
              </>
            ) : null}
            {onPlan ? <Text style={[font(500, 13), foodText.muted]}>{FOOTNOTE}</Text> : null}
          </>
        )}
      </View>

      <AddItemsSheet
        visible={adding}
        recipeNames={s.recipeNames}
        onList={s.onList}
        onClose={() => setAdding(false)}
        onAdd={async (names) => {
          const saved = await s.addItems(names);
          if (saved) setToast(saved === 1 ? 'Added 1 item' : `Added ${saved} items`);
          return failText(saved !== false);
        }}
      />
      <ListNameSheet
        mode={naming}
        start={naming === 'rename' ? (ownList?.name ?? '') : ''}
        onClose={() => setNaming(null)}
        onSave={async (name) => failText(naming === 'rename' && ownList ? await s.renameList(ownList.id, name) : await s.createList(name))}
      />
      <ItemSheet
        row={open}
        onClose={() => setOpen(null)}
        onSave={async (amount) => (open?.itemId ? failText(await s.setAmount(open.itemId, amount)) : null)}
        onRemove={async () => (open?.itemId ? failText(await s.removeItem(open.itemId)) : null)}
        onRemoveRecipe={async (recipeId) => failText(await s.removeRecipe(recipeId))}
      />
      <MenuSheet
        title={menu && ownList ? (ownList.name ?? '') : null}
        onClose={() => setMenu(false)}
        cancelTestID="shopping-list-menu-cancel"
        items={[
          { label: 'Rename list', icon: 'pencil', testID: 'shopping-list-rename', onPress: () => { setMenu(false); setNaming('rename'); } },
          { label: 'Delete list…', icon: 'bin', destructive: true, testID: 'shopping-list-delete', onPress: () => { setMenu(false); confirmDelete(); } },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, alignSelf: 'stretch', flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  title: { flex: 1, fontSize: 28, lineHeight: 31 },
  chipScroll: { marginHorizontal: -16, flexGrow: 0 },
  chipRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 0 },
  card: { borderRadius: radius.card, backgroundColor: palette.card, overflow: 'hidden' },
  cardLine: { borderWidth: 1, borderColor: palette.divider },
  hairTop: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.divider },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, minHeight: 64 },
  skelText: { flex: 1, gap: 6 },
  sec: { marginTop: 8 },
});

import type { ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCart } from '../cart/CartContext';
import { cartItemKey } from '../cart/cartLogic';
import { MAX_ITEM_QUANTITY } from '../commerceRules';
import { useCatalog } from '../catalog/CatalogContext';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import { Pressable } from '../components/pressable';
import { AppButton, StateView } from '../components/ui';
import { formatPriceCents } from '../data/catalog';
import {
  getListLayoutTransition,
  useAppReducedMotion,
} from '../theme/motion';
import { COLORS, FONTS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';

type CartScreenProps = {
  onOpenProductDetail: (productId: string) => void;
  onTryOn: (product: Product) => void;
  onBrowseShop: () => void;
  onCheckout: () => void;
};

export default function CartScreen({ onOpenProductDetail, onTryOn, onBrowseShop, onCheckout }: CartScreenProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const { catalog, productsById, lensStates, refreshing, refreshCatalog } = useCatalog();
  const {
    summary, hydrated, commerceStatus, retryCommerceStorage, incrementItem, decrementItem, removeItem, clearCart,
  } = useCart();

  const layoutTransition = getListLayoutTransition(reducedMotion);
  const exitAnimation = reducedMotion ? undefined : FadeOutRight.duration(180);
  const bottomDockPadding = LAYOUT.floatingDockHeight + Math.max(12, insets.bottom + 4) + 12;

  function confirmClear() {
    Alert.alert('清空购物车', '确定要清空购物车中的全部商品吗？', [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: clearCart },
    ]);
  }

  let statusView: ReactNode = null;
  if (commerceStatus === 'error') {
    statusView = (
      <StateView
        kind="error"
        icon="cart"
        title="购物车暂时无法读取"
        body="本机购物车没有变化，可以重新读取。"
        actionLabel="重试"
        onAction={retryCommerceStorage}
      />
    );
  } else if (!hydrated) {
    statusView = <StateView kind="loading" title="正在读取本地购物车…" />;
  } else if (catalog === null && summary.unavailableItems.length > 0) {
    statusView = (
      <StateView
        kind="empty"
        icon="cart"
        title="等待云端目录同步"
        body={`本地保留了 ${summary.unavailableItems.length} 款加购记录，需连接云端目录后才能核对名称、价格并试戴。`}
        actionLabel={refreshing ? '正在同步…' : '重新同步云端目录'}
        onAction={() => void refreshCatalog('manual')}
      />
    );
  } else if (summary.lines.length === 0 && summary.unavailableItems.length === 0) {
    statusView = (
      <StateView
        kind="empty"
        icon="cart"
        title="购物车还是空的"
        body="先去挑选喜欢的美瞳款式，或试戴满意后再加入购物车。"
        actionLabel="去逛逛商城"
        onAction={onBrowseShop}
      />
    );
  }

  const cartQuantity =
    summary.totalQuantity +
    summary.unavailableItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <View style={styles.root}>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.list, statusView && styles.statusContent]}>
        {!statusView && (
          <View style={styles.listActions}>
            <Text style={styles.listCount}>共 {cartQuantity} 件</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空购物车"
              pressAnimation={{ scale: 0.94, useSpring: true }}
              onPress={confirmClear}
              style={styles.clearButton}
            >
              <Text style={styles.clearText}>清空</Text>
            </Pressable>
          </View>
        )}

        {statusView && (
          <View style={[styles.emptyContainer, { paddingBottom: bottomDockPadding }]}>
            {statusView}
          </View>
        )}
        {!statusView && summary.lines.map(({ product, quantity, subtotalCents, unitPriceCents, variantId, variant }) => {
          const itemName = variant ? `${product.name} · ${variant.label}` : product.name;
          const details = [...new Set([product.wearCycle, variant?.label, variant?.packSpec ?? product.packSpec])]
            .filter(Boolean).join(' · ');
          return (
            <Animated.View
              key={cartItemKey(product.id, variantId)}
              layout={layoutTransition}
              exiting={exitAnimation}
              style={styles.card}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`查看 ${itemName} 详情`}
                pressAnimation={{ scale: 0.985, useSpring: true }}
                onPress={() => onOpenProductDetail(product.id)}
                style={styles.itemMain}
              >
                <LensPreview
                  textureUri={lensStates[product.lensId]?.uri ?? null}
                  swatchHex={product.swatchHex}
                  ringHex={product.ringHex}
                  size={62}
                  surface="light"
                />
                <View style={styles.itemInfo}>
                  <Text style={styles.itemName}>{product.name}</Text>
                  <Text style={styles.itemMeta}>
                    {details} · 单价 {formatPriceCents(unitPriceCents)}
                  </Text>
                  <View style={styles.subtotalRow}>
                    <Text style={styles.subtotalLabel}>小计</Text>
                    <NumberFlow fontFamily={FONTS.numeric}
                      value={subtotalCents / 100}
                      prefix="¥"
                      decimals={2}
                      fontSize={16}
                      fontWeight="800"
                      color={COLORS.ink}
                    />
                  </View>
                </View>
              </Pressable>

              <View style={styles.itemActions}>
                <View style={styles.stepper}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`减少 ${itemName} 数量`}
                    feedback={{ haptic: false }}
                    pressAnimation={{ scale: 0.9, useSpring: true }}
                    onPress={() => decrementItem(product.id, variantId)}
                    style={styles.stepButton}
                  >
                    <Text style={styles.stepSymbol}>-</Text>
                  </Pressable>
                  <View
                    accessible
                    accessibilityLabel={`${itemName} 数量 ${quantity}${quantity >= MAX_ITEM_QUANTITY ? '，已达上限' : ''}`}
                    style={styles.quantityWrap}
                  >
                    <NumberFlow fontFamily={FONTS.numeric}
                      value={quantity}
                      fontSize={15}
                      fontWeight="800"
                      color={COLORS.ink}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={quantity >= MAX_ITEM_QUANTITY
                      ? `${itemName}，已达 ${MAX_ITEM_QUANTITY} 件`
                      : `增加 ${itemName} 数量`}
                    disabled={quantity >= MAX_ITEM_QUANTITY}
                    feedback={{ haptic: false }}
                    pressAnimation={{ scale: 0.9, useSpring: true }}
                    onPress={() => incrementItem(product.id, variantId)}
                    style={[styles.stepButton, quantity >= MAX_ITEM_QUANTITY && styles.stepDisabled]}
                  >
                    <Text style={styles.stepSymbol}>+</Text>
                  </Pressable>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`试戴 ${product.name}`}
                  pressAnimation={{ scale: 0.94, useSpring: true }}
                  onPress={() => onTryOn(product)}
                  style={styles.tryOnButton}
                >
                  <Text style={styles.tryOnText}>试戴</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`移除 ${itemName}`}
                  pressAnimation={{ scale: 0.94, useSpring: true }}
                  onPress={() => removeItem(product.id, variantId)}
                  style={styles.removeButton}
                >
                  <Text style={styles.removeText}>移除</Text>
                </Pressable>
              </View>
            </Animated.View>
          );
        })}

        {!statusView && catalog !== null && summary.unavailableItems.length > 0 && (
          <View style={styles.unavailableSection}>
            <Text style={styles.unavailableHeader}>以下款式或规格暂不可购</Text>
            {summary.unavailableItems.map((item) => {
              const product = productsById[item.productId];
              const variant = product?.variants?.find((option) => option.id === item.variantId);
              const title = product?.name ?? item.productId;
              const option = variant?.label ?? item.variantId;
              const label = option ? `${title} · ${option}` : title;
              return (
                <Animated.View
                  key={cartItemKey(item.productId, item.variantId)}
                  layout={layoutTransition}
                  exiting={exitAnimation}
                  style={styles.unavailableCard}
                >
                  <View style={styles.unavailableInfo}>
                    <View style={styles.unavailableBadge}>
                      <Text style={styles.unavailableBadgeText}>暂不可购</Text>
                    </View>
                    <Text style={styles.unavailableId} numberOfLines={1}>
                      {label}
                    </Text>
                    <Text style={styles.unavailableMeta}>原加购数量：{item.quantity} 件</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`移除暂不可购商品 ${label}`}
                    pressAnimation={{ scale: 0.94, useSpring: true }}
                    onPress={() => removeItem(item.productId, item.variantId)}
                    style={styles.unavailableRemoveButton}
                  >
                    <Text style={styles.removeText}>移除</Text>
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {!statusView && <View style={[styles.footer, { paddingBottom: bottomDockPadding }]}>
        <View style={styles.totalRow}>
          <View style={styles.countRow}>
            <Text style={styles.totalCount}>在架共</Text>
            <NumberFlow fontFamily={FONTS.numeric}
              value={summary.totalQuantity}
              fontSize={15}
              fontWeight="800"
              color={COLORS.ink}
            />
            <Text style={styles.totalCount}>件</Text>
          </View>
          <View style={styles.totalPriceGroup}>
            <Text style={styles.totalLabel}>合计</Text>
            <NumberFlow fontFamily={FONTS.numeric}
              value={summary.totalCents / 100}
              prefix="¥"
              decimals={2}
              fontSize={24}
              fontWeight="800"
              color={COLORS.ink}
            />
          </View>
        </View>
        {summary.unavailableItems.length > 0 && (
          <Text style={styles.demoNote}>
            {summary.unavailableItems.length} 款已下架商品将留在购物车，结算仅包含在售商品。
          </Text>
        )}
        {summary.lines.length > 0 && (
          <AppButton label="模拟结算" onPress={onCheckout} fullWidth />
        )}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  listActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  listCount: {
    color: COLORS.inkMuted,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  clearButton: {
    minWidth: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.danger,
  },
  scroll: {
    flex: 1,
  },
  list: {
    padding: 16,
    gap: 12,
  },
  statusContent: { flexGrow: 1 },
  card: {
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.surface,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  itemMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemInfo: {
    flex: 1,
    gap: 4,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.ink,
  },
  itemMeta: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  subtotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtotalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  itemActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: COLORS.surfaceMuted,
    padding: 3,
    gap: 4,
  },
  stepButton: {
    width: LAYOUT.minTouchTarget,
    height: LAYOUT.minTouchTarget,
    borderRadius: 9,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: { backgroundColor: COLORS.surfaceMuted },
  stepSymbol: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.ink,
  },
  quantityWrap: {
    minWidth: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryOnButton: {
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryOnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  removeButton: {
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.danger,
  },
  unavailableSection: {
    marginTop: 4,
    gap: 10,
  },
  unavailableHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkMuted,
    paddingHorizontal: 4,
  },
  unavailableCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 14,
  },
  unavailableInfo: {
    flex: 1,
    gap: 4,
  },
  unavailableBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    backgroundColor: COLORS.dangerSurface,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  unavailableBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.danger,
  },
  unavailableId: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  unavailableMeta: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  unavailableRemoveButton: {
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 6,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  totalCount: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  totalPriceGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  demoNote: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  checkoutButton: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: LAYOUT.radiusButton,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginTop: 4,
    backgroundColor: COLORS.ink,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: COLORS.canvas,
  },
  emptyHero: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.stage,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyMark: {
    fontSize: 30,
    color: COLORS.gold,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  browseButton: {
    marginTop: 6,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: COLORS.ink,
    paddingHorizontal: 24,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  browseButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});

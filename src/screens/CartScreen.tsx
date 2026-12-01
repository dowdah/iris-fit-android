import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCart } from '../cart/CartContext';
import { MAX_ITEM_QUANTITY } from '../cart/cartLogic';
import { useCatalog } from '../catalog/CatalogContext';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import { Pressable } from '../components/pressable';
import { formatPriceCents } from '../data/catalog';
import {
  getListLayoutTransition,
  useAppReducedMotion,
} from '../theme/motion';
import { COLORS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';

type CartScreenProps = {
  onOpenProductDetail: (productId: string) => void;
  onTryOn: (product: Product) => void;
  onBrowseShop: () => void;
};

export default function CartScreen({ onOpenProductDetail, onTryOn, onBrowseShop }: CartScreenProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const { catalog, lensStates, refreshing, refreshCatalog } = useCatalog();
  const { summary, hydrated, incrementItem, decrementItem, removeItem, clearCart } = useCart();

  const layoutTransition = getListLayoutTransition(reducedMotion);
  const exitAnimation = reducedMotion ? undefined : FadeOutRight.duration(180);
  const bottomDockPadding = LAYOUT.floatingDockHeight + Math.max(12, insets.bottom + 4) + 12;

  function confirmClear() {
    Alert.alert('清空购物车', '确定要清空购物车中的全部商品吗？', [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: clearCart },
    ]);
  }

  if (!hydrated) {
    return (
      <View style={[styles.emptyContainer, { paddingBottom: bottomDockPadding }]}>
        <Text style={styles.emptySubtitle}>正在读取本地购物车...</Text>
      </View>
    );
  }

  if (catalog === null && summary.unavailableItems.length > 0) {
    return (
      <View style={[styles.emptyContainer, { paddingBottom: bottomDockPadding }]}>
        <View style={styles.emptyHero}>
          <Text style={styles.emptyMark}>◎</Text>
        </View>
        <Text accessibilityRole="header" style={styles.emptyTitle}>
          等待云端目录同步
        </Text>
        <Text style={styles.emptySubtitle}>
          本地保留了 {summary.unavailableItems.length} 款加购记录，需连接云端目录后才能核对名称、价格并试戴。
        </Text>
        <Pressable
          accessibilityRole="button"
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => void refreshCatalog('manual')}
          style={styles.browseButton}
        >
          <Text style={styles.browseButtonText}>
            {refreshing ? '正在同步...' : '重新同步云端目录'}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (summary.lines.length === 0 && summary.unavailableItems.length === 0) {
    return (
      <View style={[styles.emptyContainer, { paddingBottom: bottomDockPadding }]}>
        <View style={styles.emptyHero}>
          <Text style={styles.emptyMark}>◎</Text>
        </View>
        <Text accessibilityRole="header" style={styles.emptyTitle}>
          购物车还是空的
        </Text>
        <Text style={styles.emptySubtitle}>
          先去挑选喜欢的美瞳款式，或试戴满意后再加入购物车。
        </Text>
        <Pressable
          accessibilityRole="button"
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={onBrowseShop}
          style={styles.browseButton}
        >
          <Text style={styles.browseButtonText}>去逛逛商城</Text>
        </Pressable>
      </View>
    );
  }

  const totalBadgeCount =
    summary.totalQuantity +
    summary.unavailableItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text accessibilityRole="header" style={styles.title}>
            购物车
          </Text>
          <View style={styles.headerCountBadge}>
            <NumberFlow
              value={totalBadgeCount}
              fontSize={13}
              fontWeight="800"
              color={COLORS.darkAccent}
            />
          </View>
        </View>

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

      <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
        {summary.lines.map(({ product, quantity, subtotalCents }) => (
          <Animated.View
            key={product.id}
            layout={layoutTransition}
            exiting={exitAnimation}
            style={styles.card}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`查看 ${product.name} 详情`}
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
                  {product.wearCycle} · {product.packSpec} · 单价 {formatPriceCents(product.priceCents)}
                </Text>
                <View style={styles.subtotalRow}>
                  <Text style={styles.subtotalLabel}>小计</Text>
                  <NumberFlow
                    value={subtotalCents / 100}
                    prefix="¥"
                    decimals={2}
                    fontSize={16}
                    fontWeight="800"
                    color={COLORS.lightAccent}
                  />
                </View>
              </View>
            </Pressable>

            <View style={styles.itemActions}>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`减少 ${product.name} 数量`}
                  feedback={{ haptic: false }}
                  pressAnimation={{ scale: 0.9, useSpring: true }}
                  onPress={() => decrementItem(product.id)}
                  style={styles.stepButton}
                >
                  <Text style={styles.stepSymbol}>-</Text>
                </Pressable>
                <View
                  accessible
                  accessibilityLabel={`${product.name} 数量 ${quantity}${quantity >= MAX_ITEM_QUANTITY ? '，已达上限' : ''}`}
                  style={styles.quantityWrap}
                >
                  <NumberFlow
                    value={quantity}
                    fontSize={15}
                    fontWeight="800"
                    color={COLORS.lightTextPrimary}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={quantity >= MAX_ITEM_QUANTITY
                    ? `${product.name}，已达 ${MAX_ITEM_QUANTITY} 件`
                    : `增加 ${product.name} 数量`}
                  disabled={quantity >= MAX_ITEM_QUANTITY}
                  feedback={{ haptic: false }}
                  pressAnimation={{ scale: 0.9, useSpring: true }}
                  onPress={() => incrementItem(product.id)}
                  style={[styles.stepButton, quantity >= MAX_ITEM_QUANTITY && styles.stepDisabled]}
                >
                  <Text style={styles.stepSymbol}>+</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`照片试戴 ${product.name}`}
                pressAnimation={{ scale: 0.94, useSpring: true }}
                onPress={() => onTryOn(product)}
                style={styles.tryOnButton}
              >
                <Text style={styles.tryOnText}>照片试戴</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`移除 ${product.name}`}
                pressAnimation={{ scale: 0.94, useSpring: true }}
                onPress={() => removeItem(product.id)}
                style={styles.removeButton}
              >
                <Text style={styles.removeText}>移除</Text>
              </Pressable>
            </View>
          </Animated.View>
        ))}

        {catalog !== null && summary.unavailableItems.length > 0 && (
          <View style={styles.unavailableSection}>
            <Text style={styles.unavailableHeader}>以下款式已从云端下架</Text>
            {summary.unavailableItems.map((item) => (
              <Animated.View
                key={`unavailable-${item.productId}`}
                layout={layoutTransition}
                exiting={exitAnimation}
                style={styles.unavailableCard}
              >
                <View style={styles.unavailableInfo}>
                  <View style={styles.unavailableBadge}>
                    <Text style={styles.unavailableBadgeText}>已下架</Text>
                  </View>
                  <Text style={styles.unavailableId} numberOfLines={1}>
                    款式编码：{item.productId}
                  </Text>
                  <Text style={styles.unavailableMeta}>原加购数量：{item.quantity} 件</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`移除已下架商品 ${item.productId}`}
                  pressAnimation={{ scale: 0.94, useSpring: true }}
                  onPress={() => removeItem(item.productId)}
                  style={styles.unavailableRemoveButton}
                >
                  <Text style={styles.removeText}>移除</Text>
                </Pressable>
              </Animated.View>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: bottomDockPadding }]}>
        <View style={styles.totalRow}>
          <View style={styles.countRow}>
            <Text style={styles.totalCount}>在架共</Text>
            <NumberFlow
              value={summary.totalQuantity}
              fontSize={15}
              fontWeight="800"
              color={COLORS.lightTextPrimary}
            />
            <Text style={styles.totalCount}>件</Text>
          </View>
          <View style={styles.totalPriceGroup}>
            <Text style={styles.totalLabel}>合计</Text>
            <NumberFlow
              value={summary.totalCents / 100}
              prefix="¥"
              decimals={2}
              fontSize={24}
              fontWeight="800"
              color={COLORS.lightAccent}
            />
          </View>
        </View>
        <Text style={styles.demoNote}>
          {summary.unavailableItems.length > 0
            ? `另有 ${summary.unavailableItems.length} 款已下架商品未计入合计；购物车记录保存在本机。`
            : '本地模拟购物车，重启应用后自动保留记录，不接入在线支付。'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.lightBg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: COLORS.lightCardBg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.lightCardBorder,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  headerCountBadge: {
    minWidth: 28,
    minHeight: 26,
    borderRadius: 13,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearButton: {
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.dangerText,
  },
  scroll: {
    flex: 1,
  },
  list: {
    padding: 16,
    gap: 12,
  },
  card: {
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightCardBg,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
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
    color: COLORS.lightTextPrimary,
  },
  itemMeta: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
  },
  subtotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtotalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.lightAccent,
  },
  itemActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.lightCardBorder,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: COLORS.lightSurfaceMuted,
    padding: 3,
    gap: 4,
  },
  stepButton: {
    width: LAYOUT.minTouchTarget,
    height: LAYOUT.minTouchTarget,
    borderRadius: 9,
    backgroundColor: COLORS.lightCardBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: { backgroundColor: COLORS.lightSurfaceMuted },
  stepSymbol: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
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
    backgroundColor: COLORS.lightAccentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryOnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.lightAccent,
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
    color: COLORS.dangerText,
  },
  unavailableSection: {
    marginTop: 4,
    gap: 10,
  },
  unavailableHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.lightTextSecondary,
    paddingHorizontal: 4,
  },
  unavailableCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightSurfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
    padding: 14,
  },
  unavailableInfo: {
    flex: 1,
    gap: 4,
  },
  unavailableBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    backgroundColor: COLORS.dangerBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  unavailableBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.dangerText,
  },
  unavailableId: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  unavailableMeta: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
  },
  unavailableRemoveButton: {
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    backgroundColor: COLORS.lightCardBg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.lightCardBorder,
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
    color: COLORS.lightTextSecondary,
  },
  totalPriceGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  demoNote: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: COLORS.lightBg,
  },
  emptyHero: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.darkStageBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyMark: {
    fontSize: 30,
    color: COLORS.darkAccent,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.lightTextSecondary,
    textAlign: 'center',
  },
  browseButton: {
    marginTop: 6,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: COLORS.lightAccent,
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

import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCart } from '../cart/CartContext';
import LensPreview from '../components/LensPreview';
import { formatPriceCents } from '../data/catalog';

type CartScreenProps = {
  onOpenProductDetail: (productId: string) => void;
  onBrowseShop: () => void;
};

export default function CartScreen({ onOpenProductDetail, onBrowseShop }: CartScreenProps) {
  const { summary, hydrated, incrementItem, decrementItem, removeItem, clearCart } = useCart();

  function confirmClear() {
    Alert.alert('清空购物车', '确定要清空购物车中的全部商品吗？', [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: clearCart },
    ]);
  }

  if (!hydrated) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptySubtitle}>正在读取本地购物车...</Text>
      </View>
    );
  }

  if (summary.lines.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text accessibilityRole="header" style={styles.emptyTitle}>
          购物车还是空的
        </Text>
        <Text style={styles.emptySubtitle}>
          先去挑选喜欢的美瞳款式，或试戴满意后再加入购物车。
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onBrowseShop}
          style={({ pressed }) => [styles.browseButton, pressed && styles.pressed]}
        >
          <Text style={styles.browseButtonText}>去逛逛商城</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          购物车（{summary.totalQuantity}）
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="清空购物车"
          onPress={confirmClear}
          style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
        >
          <Text style={styles.clearText}>清空</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
        {summary.lines.map(({ product, quantity, subtotalCents }) => (
          <View key={product.id} style={styles.card}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`查看 ${product.name} 详情`}
              onPress={() => onOpenProductDetail(product.id)}
              style={({ pressed }) => [styles.itemMain, pressed && styles.pressed]}
            >
              <LensPreview
                lensId={product.lensId}
                swatchHex={product.swatchHex}
                ringHex={product.ringHex}
                size={60}
              />
              <View style={styles.itemInfo}>
                <Text style={styles.itemName}>{product.name}</Text>
                <Text style={styles.itemMeta}>
                  {product.wearCycle} · {product.packSpec} · 单价 {formatPriceCents(product.priceCents)}
                </Text>
                <Text style={styles.itemSubtotal}>
                  小计 {formatPriceCents(subtotalCents)}
                </Text>
              </View>
            </Pressable>

            <View style={styles.itemActions}>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`减少 ${product.name} 数量`}
                  hitSlop={8}
                  onPress={() => decrementItem(product.id)}
                  style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
                >
                  <Text style={styles.stepSymbol}>-</Text>
                </Pressable>
                <Text
                  accessibilityLabel={`${product.name} 数量 ${quantity}`}
                  style={styles.quantityText}
                >
                  {quantity}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`增加 ${product.name} 数量`}
                  hitSlop={8}
                  onPress={() => incrementItem(product.id)}
                  style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
                >
                  <Text style={styles.stepSymbol}>+</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`移除 ${product.name}`}
                onPress={() => removeItem(product.id)}
                style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
              >
                <Text style={styles.removeText}>移除</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.totalRow}>
          <Text style={styles.totalCount}>共 {summary.totalQuantity} 件</Text>
          <View style={styles.totalPriceGroup}>
            <Text style={styles.totalLabel}>合计</Text>
            <Text style={styles.totalPrice}>{formatPriceCents(summary.totalCents)}</Text>
          </View>
        </View>
        <Text style={styles.demoNote}>
          本地模拟购物车，重启应用后自动保留记录，不接入在线支付。
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f6f8f9',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d7dfe2',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#162125',
  },
  clearButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f8eceb',
  },
  clearText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9e3b33',
  },
  scroll: {
    flex: 1,
  },
  list: {
    padding: 16,
    gap: 12,
  },
  card: {
    borderRadius: 16,
    backgroundColor: '#ffffff',
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: '#e4eaed',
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
    fontWeight: '700',
    color: '#162125',
  },
  itemMeta: {
    fontSize: 12,
    color: '#5a6b72',
  },
  itemSubtotal: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1b646d',
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e7ecef',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#f2f5f6',
    padding: 2,
    gap: 4,
  },
  stepButton: {
    width: 34,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepSymbol: {
    fontSize: 18,
    fontWeight: '600',
    color: '#162125',
  },
  quantityText: {
    minWidth: 30,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: '#162125',
  },
  removeButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  removeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9e3b33',
  },
  footer: {
    backgroundColor: '#ffffff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#d7dfe2',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  totalCount: {
    fontSize: 14,
    fontWeight: '600',
    color: '#5a6b72',
  },
  totalPriceGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#162125',
  },
  totalPrice: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1b646d',
  },
  demoNote: {
    fontSize: 12,
    color: '#677880',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: '#f6f8f9',
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#162125',
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: '#5a6b72',
    textAlign: 'center',
  },
  browseButton: {
    marginTop: 6,
    borderRadius: 12,
    backgroundColor: '#1b646d',
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  browseButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
});

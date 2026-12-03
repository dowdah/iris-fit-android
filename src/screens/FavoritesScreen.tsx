import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../catalog/CatalogContext';
import { formatCatalogDisplayPrice } from '../catalog/catalogDiscovery';
import LensPreview from '../components/LensPreview';
import { OrderButton, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { Pressable } from '../components/pressable';
import { StateView } from '../components/ui';
import { getProductById } from '../data/catalog';
import { COLORS, LAYOUT } from '../theme/tokens';
import { MAX_COMPARISON_PRODUCTS } from '../tryOn/photoComparison';
import type { Product } from '../types/catalog';

type FavoritesScreenProps = {
  productIds: readonly string[];
  storageStatus: 'loading' | 'ready' | 'error';
  busy: boolean;
  onRetry: () => void;
  onBack: () => void;
  onBrowse: () => void;
  onOpenProduct: (productId: string) => void;
  onTryOn: (product: Product) => void;
  onCompare: (productIds: readonly string[]) => void;
  onRemove: (productId: string) => void;
};

export default function FavoritesScreen({
  productIds, storageStatus, busy, onRetry, onBack, onBrowse, onOpenProduct, onTryOn, onCompare, onRemove,
}: FavoritesScreenProps) {
  const { catalog, productsById, lensStates } = useCatalog();
  const [selection, setSelection] = useState<readonly string[]>([]);
  const selectedIds = selection.filter((id) => productIds.includes(id) && getProductById(productsById, id));
  const availableCount = productIds.filter((id) => getProductById(productsById, id)).length;

  function toggleComparison(id: string) {
    setSelection((previous) => {
      const available = previous.filter((item) => productIds.includes(item) && getProductById(productsById, item));
      if (available.includes(id)) return available.filter((item) => item !== id);
      return available.length < MAX_COMPARISON_PRODUCTS ? [...available, id] : available;
    });
  }

  return (
    <View style={orderStyles.screen}>
      <OrderScreenHeader title="我的收藏" onBack={onBack} disabled={busy} />
      <ScrollView style={orderStyles.scroll} contentContainerStyle={orderStyles.content}>
        {storageStatus === 'loading' && (
          <Text accessibilityLiveRegion="polite" style={orderStyles.supporting}>正在读取本机收藏…</Text>
        )}
        {storageStatus === 'error' && (
          <StateView
            kind="error"
            icon="heart"
            title="暂时无法读取收藏"
            body="本机收藏没有变化，可以重新读取。"
            actionLabel="重新读取"
            onAction={onRetry}
          />
        )}
        {storageStatus === 'ready' && productIds.length === 0 && (
          <StateView
            kind="empty"
            icon="heart"
            title="还没有收藏"
            body="在商品详情或试戴时收藏款式，下次可以直接找回。"
            actionLabel="去逛商城"
            onAction={onBrowse}
          />
        )}
        {storageStatus === 'ready' && productIds.map((id) => {
          const product = getProductById(productsById, id);
          const selected = selectedIds.includes(id);
          const atLimit = !selected && selectedIds.length >= MAX_COMPARISON_PRODUCTS;
          const name = product?.name ?? id;
          return (
            <View style={[orderStyles.panel, styles.card]} key={id}>
              {product ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`查看 ${name} 详情`}
                  onPress={() => onOpenProduct(id)}
                  style={styles.product}
                >
                  <LensPreview
                    textureUri={lensStates[product.lensId]?.uri ?? null}
                    swatchHex={product.swatchHex}
                    ringHex={product.ringHex}
                    size={58}
                    surface="light"
                  />
                  <View style={styles.productCopy}>
                    <Text style={orderStyles.heading}>{name}</Text>
                    <Text style={orderStyles.supporting}>{product.wearCycle} · {formatCatalogDisplayPrice(product)}</Text>
                  </View>
                </Pressable>
              ) : (
                <View style={styles.productCopy}>
                  <Text style={orderStyles.heading}>{catalog ? '款式已下架' : '等待商品目录同步'}</Text>
                  <Text style={orderStyles.supporting}>{id}</Text>
                </View>
              )}
              <View style={styles.rowActions}>
                {product && (
                  <>
                    <Pressable accessibilityRole="button" accessibilityLabel={`试戴 ${name}`}
                      onPress={() => onTryOn(product)} style={styles.action}>
                      <Text style={styles.actionText}>试戴</Text>
                    </Pressable>
                    {availableCount >= 2 && (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${name} 加入对比`}
                        accessibilityState={{ checked: selected, disabled: atLimit }}
                        disabled={atLimit}
                        onPress={() => toggleComparison(id)}
                        style={[styles.action, selected && styles.selected, atLimit && styles.disabled]}
                      >
                        <Text style={[styles.actionText, selected && styles.selectedText]}>
                          {selected ? '已选对比' : '加入对比'}
                        </Text>
                      </Pressable>
                    )}
                  </>
                )}
                <Pressable accessibilityRole="button" accessibilityLabel={`移除收藏 ${name}`}
                  accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => onRemove(id)} style={styles.remove}>
                  <Text style={styles.removeText}>移除收藏</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>
      {storageStatus === 'ready' && availableCount >= 2 && (
        <View style={styles.footer}>
          <Text accessibilityLiveRegion="polite" style={orderStyles.supporting}>
            已选 {selectedIds.length} / {MAX_COMPARISON_PRODUCTS} 款，选两款或以上可用同一张照片对比。
          </Text>
          <OrderButton label="对比所选款式" disabled={selectedIds.length < 2 || busy}
            onPress={() => onCompare(selectedIds)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 12 },
  product: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  productCopy: { flexShrink: 1, gap: 5 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: {
    minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 11, paddingVertical: 7,
    borderRadius: LAYOUT.radiusButton, backgroundColor: COLORS.surfaceWarm,
  },
  actionText: { color: COLORS.ink, fontSize: 14, fontWeight: '700' },
  selected: { backgroundColor: COLORS.stage },
  selectedText: { color: COLORS.onStage },
  disabled: { opacity: 0.5 },
  remove: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { color: COLORS.inkMuted, fontSize: 14, fontWeight: '600' },
  empty: { gap: 14, paddingVertical: 16 },
  footer: {
    gap: 8, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line,
  },
});

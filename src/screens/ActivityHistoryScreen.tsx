import { FlatList, StyleSheet, Text, View } from 'react-native';

import type { ActivityStatus, BrowseHistoryEntry, HistoryKind, TryOnHistoryEntry } from '../activity/activityHistory';
import { useCatalog } from '../catalog/CatalogContext';
import AppLineIcon from '../components/AppLineIcon';
import LensPreview from '../components/LensPreview';
import { formatOrderDate, OrderButton, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { Pressable } from '../components/pressable';
import { StateView } from '../components/ui';
import { getProductById } from '../data/catalog';
import { COLORS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';

type HistoryEntry = BrowseHistoryEntry | TryOnHistoryEntry;

type ActivityHistoryScreenProps = {
  kind: HistoryKind;
  entries: readonly HistoryEntry[];
  status: ActivityStatus;
  onRetry: () => void;
  onBack: () => void;
  onBrowseShop: () => void;
  onOpenProduct: (productId: string) => void;
  onTryOn: (product: Product) => void;
};

export default function ActivityHistoryScreen({
  kind, entries, status, onRetry, onBack, onBrowseShop, onOpenProduct, onTryOn,
}: ActivityHistoryScreenProps) {
  const { catalog, productsById, lensStates, refreshCatalog, refreshing, syncStatus } = useCatalog();
  const isTryOn = kind === 'tried';
  const icon = isTryOn ? 'try-on' : 'history';
  const title = isTryOn ? '我的试戴' : '最近浏览';
  const records = status === 'ready'
    ? entries.flatMap((entry) => {
        const product = getProductById(productsById, entry.productId);
        return product ? [{ entry, product }] : [];
      })
    : [];
  const unavailableCount = catalog && status === 'ready' ? entries.length - records.length : 0;
  const catalogLoading = refreshing || syncStatus === 'bootstrapping' || syncStatus === 'syncing';
  let emptyKind: 'empty' | 'error' | 'loading' = 'empty';
  let emptyTitle = '';
  let emptyBody: string | undefined;
  let emptyActionLabel: string | undefined;
  let emptyAction: (() => void) | undefined;
  if (status === 'loading') {
    emptyKind = 'loading';
    emptyTitle = '正在读取本机记录';
  } else if (status === 'error') {
    emptyKind = 'error';
    emptyTitle = '暂时无法读取记录';
    emptyBody = '本机记录没有变化，可以重新读取。';
    emptyActionLabel = '重新读取';
    emptyAction = onRetry;
  } else if (entries.length === 0) {
    emptyTitle = isTryOn ? '还没有试戴记录' : '还没有浏览记录';
    emptyBody = isTryOn ? '成功试戴后，可以从这里再试一次。' : '打开商品详情后，可以从这里找回款式。';
    emptyActionLabel = '去逛商城';
    emptyAction = onBrowseShop;
  } else if (!catalog) {
    emptyTitle = catalogLoading ? '正在加载商品目录…' : '暂时无法加载商品目录';
    emptyBody = `已有 ${entries.length} 条本机记录`;
    if (!catalogLoading) {
      emptyActionLabel = '重试加载';
      emptyAction = () => void refreshCatalog('manual');
    }
  } else {
    emptyTitle = '记录中的款式已下架';
    emptyBody = '可到商城试试其他款式。';
    emptyActionLabel = '去逛商城';
    emptyAction = onBrowseShop;
  }

  return (
    <View style={[orderStyles.screen, styles.screen]}>
      <OrderScreenHeader title={title} onBack={onBack} />
      <FlatList
        data={records}
        keyExtractor={({ entry }) => entry.productId}
        contentContainerStyle={[orderStyles.content, records.length === 0 && styles.emptyContent]}
        renderItem={({ item: { entry, product } }) => {
          const date = formatOrderDate(entry.atMs);
          const mode = 'mode' in entry ? (entry.mode === 'live' ? '实时试戴' : '照片试戴') : null;
          return (
            <View style={styles.panel}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={[product.name, mode, date, '查看商品详情'].filter(Boolean).join('，')}
                onPress={() => onOpenProduct(product.id)}
                style={styles.product}
              >
                <LensPreview
                  textureUri={lensStates[product.lensId]?.uri ?? null}
                  swatchHex={product.swatchHex}
                  ringHex={product.ringHex}
                  size={52}
                />
                <View style={styles.productCopy}>
                  <Text style={styles.heading}>{product.name}</Text>
                  {mode && <Text style={styles.mode}>{mode}</Text>}
                  <Text style={styles.supporting}>{date}</Text>
                </View>
                <AppLineIcon name="chevron-right" color={COLORS.inkMuted} size={18} />
              </Pressable>
              {isTryOn && (
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`再次试戴 ${product.name}`}
                    onPress={() => onTryOn(product)}
                    style={styles.tryOn}
                  >
                    <Text style={styles.mode}>再次试戴</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          <StateView
            kind={emptyKind}
            icon={icon}
            title={emptyTitle}
            body={emptyBody}
            actionLabel={emptyActionLabel}
            onAction={emptyAction}
          />
        }
        ListFooterComponent={records.length > 0 && unavailableCount > 0 ? (
          <Text style={[styles.supporting, styles.centered]}>{unavailableCount} 条记录中的款式已下架</Text>
        ) : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: COLORS.canvas },
  panel: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.line,
    borderRadius: LAYOUT.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
  },
  product: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  productCopy: { flex: 1, gap: 4 },
  heading: { color: COLORS.ink, fontSize: 16, fontWeight: '700' },
  supporting: { color: COLORS.inkMuted, fontSize: 13, lineHeight: 20 },
  mode: { color: COLORS.goldInk, fontSize: 13, fontWeight: '700' },
  centered: { textAlign: 'center' },
  actions: {
    alignItems: 'flex-end',
    borderTopColor: COLORS.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
  },
  tryOn: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 4 },
  emptyContent: { flexGrow: 1, justifyContent: 'center' },
  emptyPanel: { alignItems: 'stretch', padding: 20, gap: 12 },
  iconTile: {
    alignSelf: 'center', alignItems: 'center', justifyContent: 'center',
    width: 48, height: 48, borderRadius: 14, backgroundColor: COLORS.surfaceMuted,
  },
});

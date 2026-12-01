import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../catalog/CatalogContext';
import LensPreview from '../components/LensPreview';
import { NumberFlow } from '../components/number-flow';
import { Pressable } from '../components/pressable';
import { getLensById } from '../data/catalog';
import { COLORS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';

type ProductDetailScreenProps = {
  product: Product;
  cartCount: number;
  backLabel: string;
  onBack: () => void;
  onTryOn: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOpenCart: () => void;
};

export default function ProductDetailScreen({
  product,
  cartCount,
  backLabel,
  onBack,
  onTryOn,
  onAddToCart,
  onOpenCart,
}: ProductDetailScreenProps) {
  const { lensesById, lensStates } = useCatalog();
  const lens = getLensById(lensesById, product.lensId);
  const lensState = lensStates[product.lensId];
  const textureUri = lensState?.uri ?? null;

  const heroMetrics = [
    { label: '佩戴周期', value: product.wearCycle },
    { label: '着色直径', value: product.graphicDiameterMm },
  ];
  const secondarySpecs = [
    { label: '包装规格', value: product.packSpec },
    { label: '总直径', value: product.diameterMm },
    { label: '含水量', value: product.waterContent },
    { label: '基弧', value: product.baseCurveMm },
    { label: '试戴纹理', value: lens?.label ?? product.toneLabel },
    { label: '色彩定位', value: product.toneLabel },
  ];

  const badgeText = cartCount > 99 ? '99+' : String(cartCount);

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          pressAnimation={{ scale: 0.94, useSpring: true }}
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>

        <Text style={styles.topTitle} numberOfLines={1}>
          商品详情
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            cartCount > 0 ? `查看购物车，当前 ${cartCount} 件商品` : '查看购物车'
          }
          pressAnimation={{ scale: 0.94, useSpring: true }}
          onPress={onOpenCart}
          style={styles.topCartButton}
        >
          <Text style={styles.topCartText}>购物车</Text>
          {cartCount > 0 && (
            <View style={styles.topCartBadge}>
              <Text style={styles.topCartBadgeText}>{badgeText}</Text>
            </View>
          )}
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.heroStage}>
          <View style={styles.pillRow}>
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>{product.wearCycle}</Text>
            </View>
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>{product.packSpec}</Text>
            </View>
            <View style={styles.darkAccentPill}>
              <Text style={styles.darkAccentPillText}>{product.toneLabel}</Text>
            </View>
          </View>

          <LensPreview
            textureUri={textureUri}
            swatchHex={product.swatchHex}
            ringHex={product.ringHex}
            size={152}
            surface="dark"
          />

          {lensState?.status === 'downloading' && (
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>正在下载云端镜片纹理...</Text>
            </View>
          )}
          {lensState?.status === 'error' && (
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>云端镜片纹理暂未就绪，可在试戴页重试</Text>
            </View>
          )}

          <View style={styles.heroInfo}>
            <Text accessibilityRole="header" style={styles.name}>
              {product.name}
            </Text>
            <Text style={styles.subtitle}>{product.subtitle}</Text>
            <View style={styles.priceWrap}>
              <NumberFlow
                value={product.priceCents / 100}
                prefix="¥"
                decimals={2}
                fontSize={28}
                fontWeight="800"
                color={COLORS.darkAccent}
              />
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>核心光学参数</Text>
          <View style={styles.heroBentoRow}>
            {heroMetrics.map((metric) => (
              <View key={metric.label} style={styles.heroBentoTile}>
                <Text style={styles.heroBentoLabel}>{metric.label}</Text>
                <Text style={styles.heroBentoValue}>{metric.value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.specGrid}>
            {secondarySpecs.map((item) => (
              <View key={item.label} style={styles.specItem}>
                <Text style={styles.specLabel}>{item.label}</Text>
                <Text style={styles.specValue}>{item.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>款式说明</Text>
          <Text style={styles.description}>{product.description}</Text>
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>
              照片试戴仅预览镜片外观，不判断实际佩戴是否合适。照片默认在手机本地处理，不上云保存。
            </Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`照片试戴 ${product.name}`}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => onTryOn(product)}
          style={styles.tryButton}
        >
          <Text style={styles.tryButtonText}>照片试戴</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`将 ${product.name} 加入购物车`}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => onAddToCart(product)}
          style={styles.cartButton}
        >
          <Text style={styles.cartButtonText}>加入购物车</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.lightBg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.lightCardBg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.lightCardBorder,
    gap: 8,
  },
  backButton: {
    minWidth: 74,
    minHeight: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  backText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.lightAccent,
  },
  topTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  topCartButton: {
    minHeight: LAYOUT.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.lightSurfaceMuted,
    paddingHorizontal: 12,
  },
  topCartText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  topCartBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightAccent,
  },
  topCartBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 24,
  },
  heroStage: {
    alignItems: 'center',
    borderRadius: 24,
    backgroundColor: COLORS.darkStageBg,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
    padding: 20,
    gap: 16,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  darkPill: {
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.darkCardBg,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  darkPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.darkTextSecondary,
  },
  darkAccentPill: {
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.darkAccentSurface,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  darkAccentPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.darkAccent,
  },
  heroInfo: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.darkTextPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.darkTextSecondary,
    textAlign: 'center',
  },
  priceWrap: {
    marginTop: 4,
  },
  card: {
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightCardBg,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  heroBentoRow: {
    flexDirection: 'row',
    gap: 10,
  },
  heroBentoTile: {
    flex: 1,
    minHeight: 72,
    borderRadius: 14,
    backgroundColor: COLORS.lightAccentSoft,
    padding: 12,
    justifyContent: 'center',
    gap: 4,
  },
  heroBentoLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.lightAccentWarm,
  },
  heroBentoValue: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  specGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  specItem: {
    width: '47%',
    minHeight: 58,
    borderRadius: 12,
    backgroundColor: COLORS.lightSurfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
    gap: 2,
  },
  specLabel: {
    fontSize: 12,
    color: COLORS.lightTextSecondary,
  },
  specValue: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.lightTextPrimary,
  },
  noticeBox: {
    borderRadius: 12,
    backgroundColor: COLORS.lightAccentSoft,
    padding: 12,
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.lightAccent,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.lightCardBg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.lightCardBorder,
  },
  tryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: LAYOUT.radiusButton,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightAccentSoft,
  },
  tryButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.lightAccent,
  },
  cartButton: {
    flex: 1.35,
    minHeight: 50,
    borderRadius: LAYOUT.radiusButton,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lightAccent,
  },
  cartButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});

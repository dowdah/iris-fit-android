import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../catalog/CatalogContext';
import { formatCatalogDisplayPackSpec, formatCatalogDisplayPrice } from '../catalog/catalogDiscovery';
import type { CartAddResult } from '../cart/CartContext';
import AddToCartButton from '../components/AddToCartButton';
import LensPreview from '../components/LensPreview';
import ProductVariantOptions from '../components/ProductVariantOptions';
import { NumberFlow } from '../components/number-flow';
import { Pressable } from '../components/pressable';
import { ScreenHeader } from '../components/ui';
import { formatPriceCents, getLensById } from '../data/catalog';
import { COLORS, FONTS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';

type ProductDetailScreenProps = {
  product: Product;
  cartCount: number;
  backLabel: string;
  favorite: boolean;
  favoriteBusy: boolean;
  onToggleFavorite: () => void;
  onBack: () => void;
  onTryOn: (product: Product) => void;
  onAddToCart: (product: Product, variantId?: string) => CartAddResult;
  onOpenCart: () => void;
};

export default function ProductDetailScreen({
  product,
  cartCount,
  backLabel,
  favorite,
  favoriteBusy,
  onToggleFavorite,
  onBack,
  onTryOn,
  onAddToCart,
  onOpenCart,
}: ProductDetailScreenProps) {
  const { lensesById, lensStates } = useCatalog();
  const [selectedId, setSelectedId] = useState<string>();
  const variants = product.variants ?? [];
  const selectedVariant = variants.find((variant) => variant.id === selectedId && variant.available !== false);
  const packSpec = formatCatalogDisplayPackSpec(product, selectedVariant);
  const unitPrice = selectedVariant?.priceCents ?? (variants.length ? undefined : product.priceCents);
  const lens = getLensById(lensesById, product.lensId);
  const lensState = lensStates[product.lensId];
  const textureUri = lensState?.uri ?? null;

  const heroMetrics = [
    { label: '佩戴周期', value: product.wearCycle },
    { label: '着色直径', value: product.graphicDiameterMm },
  ];
  const secondarySpecs = [
    { label: '包装规格', value: packSpec },
    { label: '总直径', value: product.diameterMm },
    { label: '含水量', value: product.waterContent },
    { label: '基弧', value: product.baseCurveMm },
    { label: '试戴纹理', value: lens?.label ?? product.toneLabel },
    { label: '色彩定位', value: product.toneLabel },
  ];

  const badgeText = cartCount > 99 ? '99+' : String(cartCount);

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="商品详情"
        onBack={onBack}
        backLabel={backLabel}
        style={styles.topBar}
        right={(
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
        )}
      />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.heroStage}>
          <View style={styles.pillRow}>
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>{product.wearCycle}</Text>
            </View>
            <View style={styles.darkPill}>
              <Text style={styles.darkPillText}>{packSpec}</Text>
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
              {variants.length > 0 ? (
                <Text style={styles.rangePrice}>
                  {unitPrice === undefined ? formatCatalogDisplayPrice(product) : formatPriceCents(unitPrice)}
                </Text>
              ) : (
                <NumberFlow fontFamily={FONTS.numeric}
                  value={product.priceCents / 100}
                  prefix="¥"
                  decimals={2}
                  fontSize={28}
                  fontWeight="800"
                  color={COLORS.gold}
                />
              )}
            </View>
          </View>
        </View>

        {variants.length > 0 && (
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.cardTitle}>购买规格</Text>
            <ProductVariantOptions variants={variants} selectedId={selectedVariant?.id} onSelect={setSelectedId} />
          </View>
        )}

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.cardTitle}>核心参数</Text>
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
              试戴仅预览镜片外观，不判断实际佩戴是否合适。照片和前摄画面仅在本机处理。
            </Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favorite ? `取消收藏 ${product.name}` : `收藏 ${product.name}`}
          accessibilityState={{ selected: favorite, busy: favoriteBusy, disabled: favoriteBusy }}
          disabled={favoriteBusy}
          feedback={{ haptic: true, hapticType: 'selection' }}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          onPress={onToggleFavorite}
          style={[styles.favoriteButton, favorite && styles.favoriteSelected]}
        >
          <Text style={[styles.favoriteLabel, favorite && styles.favoriteLabelSelected]}>{favorite ? '♥\uFE0E' : '♡'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`试戴 ${product.name}`}
          pressAnimation={{ scale: 0.96, useSpring: true }}
          feedback={{ haptic: true, hapticType: 'medium' }}
          onPress={() => onTryOn(product)}
          style={styles.tryButton}
        >
          <Text style={styles.tryButtonText}>试戴</Text>
        </Pressable>
        <AddToCartButton
          product={product}
          variantId={selectedVariant?.id}
          onSelectVariant={setSelectedId}
          onAddToCart={onAddToCart}
          style={styles.cartButton}
          primary
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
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
    color: COLORS.ink,
  },
  topTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
  },
  topCartButton: {
    minHeight: LAYOUT.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
  },
  topCartText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  topCartBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.ink,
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
    backgroundColor: COLORS.stage,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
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
    backgroundColor: COLORS.stageRaised,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  darkPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.onStageMuted,
  },
  darkAccentPill: {
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.stageAccentSurface,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  darkAccentPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.gold,
  },
  heroInfo: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.onStage,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.onStageMuted,
    textAlign: 'center',
  },
  priceWrap: {
    marginTop: 4,
  },
  rangePrice: {
    fontFamily: FONTS.numeric,
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.gold,
    textAlign: 'center',
  },
  favoriteButton: {
    width: LAYOUT.minTouchTarget,
    minHeight: LAYOUT.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: LAYOUT.radiusButton,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  favoriteSelected: {
    borderColor: COLORS.goldInk,
    backgroundColor: COLORS.surfaceWarm,
  },
  favoriteLabel: { color: COLORS.ink, fontSize: 23 },
  favoriteLabelSelected: { color: COLORS.goldInk },
  card: {
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.surface,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.ink,
  },
  heroBentoRow: {
    flexDirection: 'row',
    gap: 10,
  },
  heroBentoTile: {
    flex: 1,
    minHeight: 72,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceWarm,
    padding: 12,
    justifyContent: 'center',
    gap: 4,
  },
  heroBentoLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.goldInk,
  },
  heroBentoValue: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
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
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
    gap: 2,
  },
  specLabel: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  specValue: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.ink,
  },
  noticeBox: {
    borderRadius: 12,
    backgroundColor: COLORS.surfaceWarm,
    padding: 12,
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  tryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: LAYOUT.radiusButton,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceWarm,
  },
  tryButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  cartButton: {
    flex: 1.35,
    minHeight: 50,
    borderRadius: LAYOUT.radiusButton,
  },
});

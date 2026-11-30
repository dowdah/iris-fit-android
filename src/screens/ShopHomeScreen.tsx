import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import LensPreview from '../components/LensPreview';
import Pagination from '../components/pagination';
import { Pressable } from '../components/pressable';
import { ScaleCarousel } from '../components/scale-carousel';
import SegmentedControl from '../components/segmented-control';
import {
  CATEGORIES,
  formatPriceCents,
  getFeaturedProducts,
  getProductsByCategory,
} from '../data/catalog';
import {
  getCardEnterAnimation,
  getListLayoutTransition,
  useAppReducedMotion,
} from '../theme/motion';
import { COLORS, LAYOUT } from '../theme/tokens';
import type { CategoryId, Product } from '../types/catalog';

type ShopHomeScreenProps = {
  onSelectProduct: (product: Product) => void;
  onTryOnProduct: (product: Product) => void;
};

const featuredProducts = getFeaturedProducts();

export default function ShopHomeScreen({ onSelectProduct, onTryOnProduct }: ShopHomeScreenProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useAppReducedMotion();
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>('all');
  const [segmentWidth, setSegmentWidth] = useState(0);
  const [featuredIndex, setFeaturedIndex] = useState(0);

  const categoryIndex = Math.max(
    0,
    CATEGORIES.findIndex((category) => category.id === selectedCategory),
  );
  const visibleProducts = getProductsByCategory(selectedCategory);
  const layoutTransition = getListLayoutTransition(reducedMotion);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: LAYOUT.floatingDockClearance + insets.bottom },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.brandBadge}>
            <View style={styles.brandDot} />
            <Text style={styles.brandBadgeText}>端侧离线试戴</Text>
          </View>
          <Text style={styles.brandSeries}>2026 精选</Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          Iris Fit 美瞳馆
        </Text>
        <Text style={styles.subtitle}>
          左右滑动预览光影层次，点按卡片进入参数与真实照片试戴。
        </Text>
      </View>

      <View style={styles.showcaseSection}>
        <View style={[styles.sectionHeader, styles.showcaseHeader]}>
          <Text style={styles.sectionTitle}>精选画廊</Text>
          <Text style={styles.sectionHint}>预设推荐款式</Text>
        </View>

        <ScaleCarousel
          data={featuredProducts}
          keyExtractor={(item) => item.id}
          activeIndex={featuredIndex}
          onIndexChange={setFeaturedIndex}
          cardWidthRatio={0.78}
          cardGap={12}
          renderItem={({ item: product }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`查看 ${product.name}`}
              pressAnimation={{ scale: 0.975, useSpring: true }}
              feedback={{ haptic: true, hapticType: 'light' }}
              onPress={() => onSelectProduct(product)}
              style={styles.heroCard}
            >
              <View style={styles.heroTopRow}>
                <View style={styles.heroBadge}>
                  <Text style={styles.heroBadgeText}>{product.wearCycle}</Text>
                </View>
                <Text style={styles.heroTone}>{product.toneLabel}</Text>
              </View>

              <View style={styles.heroStage}>
                <LensPreview
                  lensId={product.lensId}
                  swatchHex={product.swatchHex}
                  ringHex={product.ringHex}
                  size={118}
                  surface="dark"
                />
              </View>

              <View style={styles.heroInfo}>
                <Text style={styles.heroName} numberOfLines={2}>
                  {product.name}
                </Text>
                <Text style={styles.heroSubtitle} numberOfLines={2}>
                  {product.subtitle}
                </Text>
              </View>

              <View style={styles.heroFooter}>
                <View>
                  <Text style={styles.heroPrice}>{formatPriceCents(product.priceCents)}</Text>
                  <Text style={styles.heroSpec}>{product.packSpec}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`试戴 ${product.name}`}
                  pressAnimation={{ scale: 0.94, useSpring: true }}
                  feedback={{ haptic: true, hapticType: 'medium' }}
                  onPress={(event) => {
                    event.stopPropagation();
                    onTryOnProduct(product);
                  }}
                  style={styles.heroCta}
                >
                  <Text style={styles.heroCtaText}>立即试戴</Text>
                </Pressable>
              </View>
            </Pressable>
          )}
        />

        <Pagination
          activeIndex={featuredIndex}
          totalItems={featuredProducts.length}
          activeColor={COLORS.lightTextPrimary}
          inactiveColor="#C7C2B9"
          onIndexChange={setFeaturedIndex}
        />
      </View>

      <View style={styles.catalogSection}>
        <View style={styles.catalogStickyHeader}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>分类浏览</Text>
            <Text style={styles.sectionHint}>共 {visibleProducts.length} 款</Text>
          </View>

          <View
            style={styles.segmentContainer}
            onLayout={({ nativeEvent }) => {
              const nextWidth = Math.floor(nativeEvent.layout.width);
              if (nextWidth > 0 && nextWidth !== segmentWidth) {
                setSegmentWidth(nextWidth);
              }
            }}
          >
            {segmentWidth > 0 && (
              <SegmentedControl
                width={segmentWidth}
                preset="light"
                segmentedControlBackgroundColor={COLORS.lightSurfaceMuted}
                activeSegmentBackgroundColor={COLORS.lightCardBg}
                paddingVertical={11}
                borderRadius={12}
                currentIndex={categoryIndex}
                onChange={(index) => {
                  const nextCategory = CATEGORIES[index];
                  if (nextCategory) setSelectedCategory(nextCategory.id);
                }}
              >
                {CATEGORIES.map((category) => {
                  const active = category.id === selectedCategory;
                  return (
                    <Text
                      key={category.id}
                      numberOfLines={1}
                      style={[styles.segmentLabel, active && styles.segmentLabelActive]}
                    >
                      {category.label}
                    </Text>
                  );
                })}
              </SegmentedControl>
            )}
          </View>
        </View>

        <View style={styles.productListViewport}>
          <View style={styles.productList}>
            {visibleProducts.map((product) => (
              <Animated.View
                key={product.id}
                entering={getCardEnterAnimation(reducedMotion)}
                layout={layoutTransition}
              >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`进入 ${product.name} 详情`}
                pressAnimation={{ scale: 0.98, useSpring: true }}
                feedback={{ haptic: true, hapticType: 'light' }}
                onPress={() => onSelectProduct(product)}
                style={styles.productCard}
              >
                <LensPreview
                  lensId={product.lensId}
                  swatchHex={product.swatchHex}
                  ringHex={product.ringHex}
                  size={76}
                  surface="light"
                />
                <View style={styles.productBody}>
                  <View style={styles.productTitleRow}>
                    <Text style={styles.productName}>{product.name}</Text>
                    <Text style={styles.price}>{formatPriceCents(product.priceCents)}</Text>
                  </View>
                  <Text style={styles.productSubtitle}>{product.subtitle}</Text>
                  <View style={styles.productFooter}>
                    <View style={styles.tagRow}>
                      <View style={styles.metaBadge}>
                        <Text style={styles.metaBadgeText}>{product.packSpec}</Text>
                      </View>
                      <View style={styles.metaBadge}>
                        <Text style={styles.metaBadgeText}>着色 {product.graphicDiameterMm}</Text>
                      </View>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`试戴 ${product.name}`}
                      pressAnimation={{ scale: 0.94, useSpring: true }}
                      feedback={{ haptic: true, hapticType: 'medium' }}
                      onPress={(event) => {
                        event.stopPropagation();
                        onTryOnProduct(product);
                      }}
                      style={styles.tryButton}
                    >
                      <Text style={styles.tryButtonText}>照片试戴</Text>
                    </Pressable>
                  </View>
                </View>
              </Pressable>
            </Animated.View>
            ))}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: COLORS.lightBg,
  },
  content: {
    paddingTop: 14,
    gap: 20,
  },
  header: {
    paddingHorizontal: 18,
    gap: 6,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  brandDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.darkAccent,
  },
  brandBadgeText: {
    color: COLORS.darkTextPrimary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  brandSeries: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.lightAccentWarm,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.lightTextSecondary,
  },
  showcaseSection: {
    gap: 8,
  },
  catalogSection: {
    paddingHorizontal: 16,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  showcaseHeader: {
    paddingHorizontal: 18,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  sectionHint: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.lightTextSecondary,
  },
  heroCard: {
    borderRadius: 24,
    backgroundColor: COLORS.darkStageBg,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
    padding: 18,
    gap: 12,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroBadge: {
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.darkAccentSurface,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.darkAccent,
  },
  heroTone: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.darkTextSecondary,
  },
  heroStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  heroInfo: {
    gap: 4,
  },
  heroName: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.darkTextPrimary,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.darkTextSecondary,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    gap: 10,
  },
  heroPrice: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.darkAccent,
  },
  heroSpec: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.darkTextSecondary,
  },
  heroCta: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 14,
    backgroundColor: COLORS.darkCtaBg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCtaText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.darkCtaText,
  },
  catalogStickyHeader: {
    gap: 10,
    zIndex: 2,
    backgroundColor: COLORS.lightBg,
  },
  segmentContainer: {
    marginVertical: -12,
  },
  segmentLabel: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.lightTextSecondary,
  },
  segmentLabelActive: {
    color: COLORS.lightTextPrimary,
    fontWeight: '800',
  },
  productListViewport: {
    overflow: 'hidden',
    zIndex: 1,
    paddingTop: 4,
  },
  productList: {
    gap: 12,
  },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightCardBg,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
  },
  productBody: {
    flex: 1,
    gap: 6,
  },
  productTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  productName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.lightTextPrimary,
  },
  price: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.lightAccent,
  },
  productSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.lightTextSecondary,
  },
  productFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  metaBadge: {
    borderRadius: 8,
    backgroundColor: COLORS.lightSurfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metaBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.lightTextPrimary,
  },
  tryButton: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 12,
    backgroundColor: COLORS.lightAccentSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.lightAccent,
  },
});

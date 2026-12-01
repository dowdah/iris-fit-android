import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCatalog } from '../catalog/CatalogContext';
import {
  AnimatedChip,
  AnimatedChipBadge,
  AnimatedChipGroup,
  AnimatedChipLabel,
} from '../components/animated-chip';
import CatalogSkeleton from '../components/CatalogSkeleton';
import LensPreview from '../components/LensPreview';
import Pagination from '../components/pagination';
import { Pressable } from '../components/pressable';
import { ScaleCarousel, type ScaleCarouselHandle } from '../components/scale-carousel';
import {
  formatPriceCents,
  getFeaturedProducts,
  getProductsByCategory,
  resolveCategory,
  resolveFeaturedIndex,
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
  onNotify?: (message: string) => void;
};

export default function ShopHomeScreen({ onSelectProduct, onNotify }: ShopHomeScreenProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lensSize = Math.min(148, Math.max(118, Math.round(width * 0.40)));
  const reducedMotion = useAppReducedMotion();
  const {
    catalog,
    productsById,
    lensStates,
    syncStatus,
    hydrated,
    refreshing,
    errorMessage,
    refreshCatalog,
  } = useCatalog();

  const [categoryId, setCategoryId] = useState<CategoryId>('all');
  const [featuredSelection, setFeaturedSelection] = useState<{ id: string | undefined; index: number }>({
    id: undefined,
    index: 0,
  });

  const categories = catalog?.categories ?? [];
  const selectedCategory = resolveCategory(catalog, categoryId);
  const featuredProducts = useMemo(
    () => getFeaturedProducts(catalog, productsById),
    [catalog, productsById],
  );
  const featuredIndex = resolveFeaturedIndex(featuredProducts, featuredSelection);
  const featuredId = featuredProducts[featuredIndex]?.id;
  const carouselRef = useRef<ScaleCarouselHandle>(null);
  const pageProgress = useSharedValue(0);
  const featuredOrder = useMemo(
    () => JSON.stringify(featuredProducts.map((product) => product.id)),
    [featuredProducts],
  );
  const scrollToPage = useCallback((index: number) => carouselRef.current?.scrollToPage(index), []);
  const featuredRef = useRef(featuredProducts);
  featuredRef.current = featuredProducts;
  const selectFeatured = useCallback((index: number) => {
    const product = featuredProducts[index];
    if (featuredRef.current === featuredProducts && product) {
      setFeaturedSelection({ id: product.id, index });
    }
  }, [featuredProducts]);
  const visibleProducts = useMemo(
    () => getProductsByCategory(catalog, selectedCategory),
    [catalog, selectedCategory],
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!catalog) return counts;
    for (const category of catalog.categories) {
      counts[category.id] =
        category.id === 'all'
          ? catalog.products.length
          : catalog.products.filter((item) => item.categoryIds.includes(category.id)).length;
    }
    return counts;
  }, [catalog]);

  useEffect(() => {
    if (selectedCategory !== categoryId) setCategoryId(selectedCategory);
  }, [categoryId, selectedCategory]);

  useEffect(() => {
    if (featuredSelection.id !== featuredId || featuredSelection.index !== featuredIndex) {
      setFeaturedSelection({ id: featuredId, index: featuredIndex });
    }
  }, [featuredSelection, featuredId, featuredIndex]);

  async function handleManualRefresh() {
    if (!hydrated) return;
    const res = await refreshCatalog('manual');
    if (!res.ok && catalog) {
      onNotify?.(res.errorMessage ?? '刷新失败，当前展示本地缓存目录。');
    } else if (res.ok && res.updated && catalog) {
      onNotify?.('云端商品目录已更新。');
    }
  }

  const layoutTransition = getListLayoutTransition(reducedMotion);
  const showInitialSkeleton =
    !catalog && (!hydrated || syncStatus === 'bootstrapping' || refreshing);

  const statusMeta = useMemo(() => {
    if (syncStatus === 'bootstrapping' || syncStatus === 'syncing') {
      return { dot: COLORS.darkAccent, label: '正在同步云端目录' };
    }
    if (syncStatus === 'ready' && catalog) {
      return { dot: '#7CE39B', label: `云端已同步 · ${catalog.revision}` };
    }
    if (syncStatus === 'offline-cached') {
      return { dot: '#F0B65B', label: '离线缓存 · 点按重试' };
    }
    return { dot: '#F07167', label: '连接失败 · 点按重试' };
  }, [syncStatus, catalog]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: LAYOUT.floatingDockClearance + insets.bottom },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing && catalog !== null}
          onRefresh={() => void handleManualRefresh()}
          tintColor={COLORS.lightAccentWarm}
          colors={[COLORS.darkStageBg]}
          progressBackgroundColor={COLORS.lightCardBg}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={statusMeta.label}
            accessibilityHint={refreshing ? undefined : '同步云端商品目录'}
            disabled={refreshing}
            pressAnimation={{ scale: 0.96, useSpring: true }}
            feedback={{ haptic: true, hapticType: 'light' }}
            onPress={() => void handleManualRefresh()}
            style={styles.brandBadge}
          >
            <View style={[styles.brandDot, { backgroundColor: statusMeta.dot }]} />
            <Text accessibilityLiveRegion="polite" style={styles.brandBadgeText}>{statusMeta.label}</Text>
          </Pressable>
          <Text style={styles.brandSeries}>端侧试戴</Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          Iris Fit 美瞳馆
        </Text>
        <Text style={styles.subtitle}>
          云端目录实时同步，下拉即可刷新款式；照片试戴全流程仍在本地离线完成。
        </Text>
      </View>

      {showInitialSkeleton ? (
        <CatalogSkeleton />
      ) : !catalog ? (
        <View style={styles.emptyStage}>
          <View style={styles.emptyOrb}>
            <Text style={styles.emptyOrbGlyph}>◎</Text>
          </View>
          <Text style={styles.emptyTitle}>暂未获取到云端商品目录</Text>
          <Text style={styles.emptySubtitle}>
            {errorMessage ?? '请检查网络连接后重试，加载后将自动缓存在本机。'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={refreshing ? '正在连接' : '重新连接云端'}
            disabled={refreshing}
            pressAnimation={{ scale: 0.95, useSpring: true }}
            feedback={{ haptic: true, hapticType: 'medium' }}
            onPress={() => void handleManualRefresh()}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>
              {refreshing ? '正在连接...' : '重新连接云端'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          {featuredProducts.length > 0 && (
            <View style={styles.showcaseSection}>
              <View style={[styles.sectionHeader, styles.showcaseHeader]}>
                <Text style={styles.sectionTitle}>精选画廊</Text>
                <Text style={styles.sectionHint}>云端推荐 {featuredProducts.length} 款</Text>
              </View>

              <ScaleCarousel
                key={featuredOrder}
                ref={carouselRef}
                data={featuredProducts}
                keyExtractor={(item) => item.id}
                activeIndex={featuredIndex}
                pageProgress={pageProgress}
                onIndexChange={selectFeatured}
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
                      <View style={styles.heroToneRow}>
                        <View
                          style={[styles.heroToneDot, { backgroundColor: product.swatchHex }]}
                          importantForAccessibility="no"
                        />
                        <Text style={styles.heroTone} numberOfLines={2}>{product.toneLabel}</Text>
                      </View>
                    </View>

                    <View style={styles.heroStage}>
                      <LensPreview
                        textureUri={lensStates[product.lensId]?.uri ?? null}
                        swatchHex={product.swatchHex}
                        ringHex={product.ringHex}
                        size={lensSize}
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
                      <View style={styles.heroCta}>
                        <Text style={styles.heroCtaText}>查看详情</Text>
                      </View>
                    </View>
                  </Pressable>
                )}
              />

              {featuredProducts.length > 1 && (
                <Pagination
                  key={`pagination:${featuredOrder}`}
                  activeIndex={featuredIndex}
                  pageProgress={pageProgress}
                  totalItems={featuredProducts.length}
                  activeColor={COLORS.lightTextPrimary}
                  inactiveColor="#8B8174"
                  availableWidth={width - insets.left - insets.right - 32}
                  itemLabels={featuredProducts.map((product) => product.name)}
                  onIndexChange={scrollToPage}
                />
              )}
            </View>
          )}

          <View style={styles.catalogSection}>
            <View style={styles.catalogStickyHeader}>
              <View style={[styles.sectionHeader, styles.catalogSectionHeader]}>
                <Text style={styles.sectionTitle}>分类浏览</Text>
                <Text style={styles.sectionHint}>共 {visibleProducts.length} 款</Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsScrollContent}
              >
                <AnimatedChipGroup
                  value={selectedCategory}
                  onValueChange={(value) => setCategoryId(String(value))}
                >
                  {categories.map((category) => (
                    <AnimatedChip.Item
                      key={category.id}
                      value={category.id}
                      accessibilityLabel={`${category.label}，共 ${categoryCounts[category.id] ?? 0} 款`}
                    >
                      <AnimatedChipLabel>{category.label}</AnimatedChipLabel>
                      <AnimatedChipBadge count={categoryCounts[category.id] ?? 0} />
                    </AnimatedChip.Item>
                  ))}
                </AnimatedChipGroup>
              </ScrollView>
            </View>

            <View style={styles.productListViewport}>
              <View style={styles.productList}>
                {visibleProducts.length === 0 ? (
                  <View style={styles.emptyCategoryCard}>
                    <Text style={styles.emptyCategoryText}>该分类暂无在架商品</Text>
                  </View>
                ) : (
                  visibleProducts.map((product) => (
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
                          textureUri={lensStates[product.lensId]?.uri ?? null}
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
                          <View style={styles.tagRow}>
                            <View style={styles.metaBadge}>
                              <Text style={styles.metaBadgeText}>{product.packSpec}</Text>
                            </View>
                            <View style={styles.metaBadge}>
                              <Text style={styles.metaBadgeText}>着色 {product.graphicDiameterMm}</Text>
                            </View>
                          </View>
                        </View>
                      </Pressable>
                    </Animated.View>
                  ))
                )}
              </View>
            </View>
          </View>
        </>
      )}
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
    gap: 8,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: LAYOUT.minTouchTarget,
    minWidth: LAYOUT.minTouchTarget,
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.darkStageBg,
    paddingHorizontal: 12,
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
    letterSpacing: 0.3,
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
  emptyStage: {
    marginHorizontal: 16,
    borderRadius: 24,
    backgroundColor: COLORS.darkStageBg,
    borderWidth: 1,
    borderColor: COLORS.darkCardBorder,
    paddingHorizontal: 22,
    paddingVertical: 30,
    alignItems: 'center',
    gap: 12,
  },
  emptyOrb: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.darkAccentSurface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyOrbGlyph: {
    fontSize: 28,
    color: COLORS.darkAccent,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.darkTextPrimary,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.darkTextSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 6,
    minHeight: 48,
    borderRadius: LAYOUT.radiusButton,
    backgroundColor: COLORS.darkCtaBg,
    paddingHorizontal: 22,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.darkCtaText,
  },
  showcaseSection: {
    gap: 8,
  },
  catalogSection: {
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
  catalogSectionHeader: {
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
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.darkTextSecondary,
  },
  heroToneRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 8 },
  heroToneDot: {
    width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: COLORS.darkTextSecondary,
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
  chipsScrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  productListViewport: {
    overflow: 'hidden',
    zIndex: 1,
    paddingHorizontal: 16,
    paddingTop: 2,
  },
  productList: {
    gap: 12,
  },
  emptyCategoryCard: {
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.lightCardBg,
    borderWidth: 1,
    borderColor: COLORS.lightCardBorder,
    paddingVertical: 26,
    alignItems: 'center',
  },
  emptyCategoryText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.lightTextSecondary,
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
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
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
});

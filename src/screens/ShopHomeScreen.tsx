import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCatalog } from '../catalog/CatalogContext';
import {
  EMPTY_DISCOVERY_FILTERS,
  filterCatalogProducts,
  formatCatalogDisplayPackSpec,
  formatCatalogDisplayPrice,
  getDiscoveryOptions,
  type DiscoveryFilters,
} from '../catalog/catalogDiscovery';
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
import { Collapsible } from '../components/ui';
import { ScaleCarousel, type ScaleCarouselHandle } from '../components/scale-carousel';
import {
  getFeaturedProducts,
  resolveCategory,
  resolveFeaturedIndex,
} from '../data/catalog';
import {
  getListLayoutTransition,
  useAppReducedMotion,
} from '../theme/motion';
import { COLORS, FONTS, LAYOUT } from '../theme/tokens';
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
  const [discovery, setDiscovery] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const searchRef = useRef<ComponentRef<typeof TextInput>>(null);
  const resultsRef = useRef<ComponentRef<typeof View>>(null);
  const scrollToResultsAfterClose = useRef(false);
  const [featuredSelection, setFeaturedSelection] = useState<{ id: string | undefined; index: number }>({
    id: undefined,
    index: 0,
  });

  const categories = catalog?.categories ?? [];
  const selectedCategory = resolveCategory(catalog, categoryId);
  const filterCount = [discovery.color, discovery.cycle, discovery.price, discovery.diameter]
    .filter((value) => value !== null).length;
  const hasQuery = discovery.query.trim().length > 0;
  const hasDiscovery = hasQuery || filterCount > 0;
  const options = useMemo(() => getDiscoveryOptions(catalog?.products ?? []), [catalog]);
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
  const matchedProducts = useMemo(
    () => catalog ? filterCatalogProducts(catalog, discovery) : [],
    [catalog, discovery],
  );
  const visibleProducts = useMemo(
    () => selectedCategory === 'all'
      ? matchedProducts
      : matchedProducts.filter((product) => product.categoryIds.includes(selectedCategory)),
    [matchedProducts, selectedCategory],
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!catalog) return counts;
    for (const category of catalog.categories) {
      counts[category.id] =
        category.id === 'all'
          ? matchedProducts.length
          : matchedProducts.filter((item) => item.categoryIds.includes(category.id)).length;
    }
    return counts;
  }, [catalog, matchedProducts]);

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

  function showAllProducts() {
    Keyboard.dismiss();
    scrollToResultsAfterClose.current = false;
    setDiscovery(EMPTY_DISCOVERY_FILTERS);
    setCategoryId('all');
    setShowFilters(false);
  }

  const scrollToResults = useCallback(() => {
    if (!scrollToResultsAfterClose.current) return;
    requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      const content = scroll?.getInnerViewRef();
      if (!scroll || !content || !scrollToResultsAfterClose.current) return;
      resultsRef.current?.measureLayout(content, (_left, top) => {
        if (!scrollToResultsAfterClose.current) return;
        scrollToResultsAfterClose.current = false;
        scroll.scrollTo({ y: top, animated: !reducedMotion });
      });
    });
  }, [reducedMotion]);

  const layoutTransition = getListLayoutTransition(reducedMotion || hasDiscovery);
  const showInitialSkeleton =
    !catalog && (!hydrated || syncStatus === 'bootstrapping' || refreshing);

  const statusMeta = useMemo(() => {
    if (syncStatus === 'bootstrapping' || syncStatus === 'syncing') {
      return { dot: COLORS.gold, label: '正在同步云端目录' };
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
      ref={scrollRef}
      style={styles.scroll}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onKeyboardDidShow={({ endCoordinates }) => {
        const input = searchRef.current;
        if (!input?.isFocused()) return;
        input.measureInWindow((_left, top, _width, height) => {
          if (input.isFocused() && top + height + 12 > endCoordinates.screenY) {
            scrollRef.current?.scrollResponderScrollNativeHandleToKeyboard(input, insets.top + 12, true);
          }
        });
      }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: LAYOUT.floatingDockClearance + insets.bottom },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing && catalog !== null}
          onRefresh={() => void handleManualRefresh()}
          tintColor={COLORS.goldInk}
          colors={[COLORS.stage]}
          progressBackgroundColor={COLORS.surface}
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
          <Text style={styles.titleLatin}>Iris Fit</Text>{' 美瞳馆'}
        </Text>
        <Text style={styles.subtitle}>
          下拉刷新。照片试戴和实时预览仅在本机处理。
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
                        <Text style={styles.heroPrice}>{formatCatalogDisplayPrice(product)}</Text>
                        <Text style={styles.heroSpec}>{formatCatalogDisplayPackSpec(product)}</Text>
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
                  activeColor={COLORS.ink}
                  inactiveColor="#8B8174"
                  availableWidth={width - insets.left - insets.right - 32}
                  itemLabels={featuredProducts.map((product) => product.name)}
                  onIndexChange={scrollToPage}
                />
              )}
            </View>
          )}

          <View style={styles.discoverySection}>
            <View style={styles.searchRow}>
              <View style={[styles.searchField, searchFocused && styles.searchFieldFocused]}>
                <TextInput
                  ref={searchRef}
                  accessibilityLabel="搜索商品"
                  placeholder="搜索名称、色系或关键词"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.searchInput}
                  value={discovery.query}
                  maxLength={80}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  onChangeText={(query) => setDiscovery((current) => ({ ...current, query }))}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  onSubmitEditing={Keyboard.dismiss}
                />
                {discovery.query.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="清除搜索"
                    onPress={() => setDiscovery((current) => ({ ...current, query: '' }))}
                    style={styles.clearSearch}
                  >
                    <Text style={styles.clearSearchText}>×</Text>
                  </Pressable>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={filterCount ? `商品筛选，已选 ${filterCount} 项` : '商品筛选'}
                accessibilityState={{ expanded: showFilters }}
                onPress={() => {
                  Keyboard.dismiss();
                  scrollToResultsAfterClose.current = false;
                  setShowFilters((visible) => !visible);
                }}
                style={[styles.filterToggle, (showFilters || filterCount > 0) && styles.filterToggleActive]}
              >
                <Text style={[styles.filterToggleText, (showFilters || filterCount > 0) && styles.filterToggleTextActive]}>
                  {filterCount > 0 ? `筛选 ${filterCount}` : '筛选'}
                </Text>
              </Pressable>
            </View>
            <Collapsible open={showFilters} onClosed={scrollToResults}>
              <View style={styles.filterPanel}>
                <DiscoveryFacet
                  label="色系" options={options.colors} value={discovery.color}
                  onChange={(color) => setDiscovery((current) => ({ ...current, color }))}
                />
                <DiscoveryFacet
                  label="佩戴周期" options={options.cycles} value={discovery.cycle}
                  onChange={(cycle) => setDiscovery((current) => ({ ...current, cycle }))}
                />
                <DiscoveryFacet
                  label="价格" options={options.prices} value={discovery.price}
                  onChange={(price) => setDiscovery((current) => ({ ...current, price }))}
                />
                <DiscoveryFacet
                  label="着色直径" options={options.diameters} value={discovery.diameter}
                  onChange={(diameter) => setDiscovery((current) => ({ ...current, diameter }))}
                />
                <View style={styles.filterActions}>
                  {filterCount > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setDiscovery((current) => ({ ...EMPTY_DISCOVERY_FILTERS, query: current.query }))}
                      style={styles.resetFilters}
                    >
                      <Text style={styles.filterToggleText}>重置筛选</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      scrollToResultsAfterClose.current = true;
                      setShowFilters(false);
                    }}
                    style={styles.showResults}
                  >
                    <Text style={styles.showResultsText}>查看结果（{visibleProducts.length} 款）</Text>
                  </Pressable>
                </View>
              </View>
            </Collapsible>
          </View>


          <Animated.View
            ref={resultsRef}
            collapsable={false}
            style={styles.catalogSection}
            entering={reducedMotion ? undefined : FadeIn.duration(200)}
          >
            <View style={styles.catalogStickyHeader}>
              <View style={[styles.sectionHeader, styles.catalogSectionHeader]}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  {hasQuery ? '搜索结果' : filterCount > 0 ? '筛选结果' : '分类浏览'}
                </Text>
                <Text accessibilityLiveRegion="polite" style={styles.sectionHint}>共 {visibleProducts.length} 款</Text>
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
                    <Text style={styles.emptyCategoryText}>
                      {hasDiscovery ? '没有符合当前条件的商品' : '该分类暂无在架商品'}
                    </Text>
                    {(hasDiscovery || selectedCategory !== 'all') && (
                      <Pressable accessibilityRole="button" onPress={showAllProducts} style={styles.emptyReset}>
                        <Text style={styles.filterToggleText}>查看全部商品</Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  visibleProducts.map((product) => (
                    <Animated.View
                      key={product.id}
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
                            <Text style={styles.price}>{formatCatalogDisplayPrice(product)}</Text>
                          </View>
                          <Text style={styles.productSubtitle}>{product.subtitle}</Text>
                          <View style={styles.tagRow}>
                            <View style={styles.metaBadge}>
                              <Text style={styles.metaBadgeText}>{formatCatalogDisplayPackSpec(product)}</Text>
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
          </Animated.View>
        </>
      )}
    </ScrollView>
  );
}

type FacetOption<Value> = { id: Value; label: string; swatch?: string };

function DiscoveryFacet<Value extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly FacetOption<Value>[];
  value: Value | null;
  onChange: (value: Value | null) => void;
}) {
  if (!options.length && value === null) return null;
  const choices: FacetOption<Value | null>[] = [{ id: null, label: '不限' }, ...options];

  return (
    <View style={styles.facet}>
      <Text style={styles.facetLabel}>{label}</Text>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.facetChoices}
      >
        {choices.map((choice) => {
          const selected = choice.id === value;
          return (
            <Pressable
              key={choice.id ?? 'any'}
              accessibilityRole="button"
              accessibilityLabel={`${label}，${choice.label}`}
              accessibilityState={{ selected }}
              onPress={() => onChange(choice.id)}
              style={[styles.facetChoice, selected && styles.facetChoiceSelected]}
            >
              {choice.swatch && <View importantForAccessibility="no" style={[styles.facetSwatch, { backgroundColor: choice.swatch }]} />}
              <Text style={[styles.facetChoiceText, selected && styles.facetChoiceTextSelected]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: COLORS.canvas,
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
    backgroundColor: COLORS.stage,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  brandDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.gold,
  },
  brandBadgeText: {
    color: COLORS.onStage,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  brandSeries: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.goldInk,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.4,
  },
  titleLatin: {
    fontFamily: FONTS.display,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkMuted,
  },
  emptyStage: {
    marginHorizontal: 16,
    borderRadius: 24,
    backgroundColor: COLORS.stage,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
    paddingHorizontal: 22,
    paddingVertical: 30,
    alignItems: 'center',
    gap: 12,
  },
  emptyOrb: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.stageAccentSurface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyOrbGlyph: {
    fontSize: 28,
    color: COLORS.gold,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.onStage,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.onStageMuted,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 6,
    minHeight: 48,
    borderRadius: LAYOUT.radiusButton,
    backgroundColor: COLORS.onStage,
    paddingHorizontal: 22,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.stage,
  },
  showcaseSection: {
    gap: 8,
  },
  discoverySection: { paddingHorizontal: 16, gap: 10 },
  searchRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  searchField: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: LAYOUT.radiusButton,
    backgroundColor: COLORS.surface,
  },
  searchFieldFocused: { borderColor: COLORS.goldInk },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: COLORS.ink,
    fontSize: 14,
  },
  clearSearch: {
    minHeight: LAYOUT.minTouchTarget,
    minWidth: LAYOUT.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchText: { fontSize: 22, color: COLORS.inkMuted },
  filterToggle: {
    minHeight: LAYOUT.minTouchTarget,
    minWidth: LAYOUT.minTouchTarget,
    maxWidth: '40%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
    borderRadius: LAYOUT.radiusButton,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  filterToggleActive: { backgroundColor: COLORS.stage, borderColor: COLORS.stage },
  filterToggleText: { color: COLORS.ink, fontWeight: '700', textAlign: 'center' },
  filterToggleTextActive: { color: COLORS.onStage },
  filterPanel: {
    borderRadius: LAYOUT.radiusCard,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
    padding: 12,
    gap: 12,
  },
  facet: { gap: 5 },
  facetLabel: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  facetChoices: { gap: 6, alignItems: 'stretch' },
  facetChoice: {
    minHeight: LAYOUT.minTouchTarget,
    minWidth: LAYOUT.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: LAYOUT.radiusPill,
    backgroundColor: COLORS.surfaceMuted,
  },
  facetChoiceSelected: { backgroundColor: COLORS.stage },
  facetChoiceText: { color: COLORS.ink, fontSize: 13, fontWeight: '600' },
  facetChoiceTextSelected: { color: COLORS.onStage },
  facetSwatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: COLORS.line },
  filterActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'stretch' },
  resetFilters: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 10 },
  showResults: {
    minHeight: LAYOUT.minTouchTarget,
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: LAYOUT.radiusButton,
    backgroundColor: COLORS.stage,
  },
  showResultsText: { color: COLORS.onStage, textAlign: 'center', fontWeight: '700' },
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
    color: COLORS.ink,
  },
  sectionHint: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  heroCard: {
    borderRadius: 24,
    backgroundColor: COLORS.stage,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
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
    backgroundColor: COLORS.stageAccentSurface,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.gold,
  },
  heroTone: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.onStageMuted,
  },
  heroToneRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 8 },
  heroToneDot: {
    width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: COLORS.onStageMuted,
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
    color: COLORS.onStage,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.onStageMuted,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    gap: 10,
  },
  heroPrice: {
    flexShrink: 1,
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.gold,
    fontFamily: FONTS.numeric,
  },
  heroSpec: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.onStageMuted,
  },
  heroCta: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 14,
    backgroundColor: COLORS.onStage,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCtaText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.stage,
  },
  catalogStickyHeader: {
    gap: 10,
    zIndex: 2,
    backgroundColor: COLORS.canvas,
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
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: 26,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 6,
  },
  emptyCategoryText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  emptyReset: { minHeight: LAYOUT.minTouchTarget, justifyContent: 'center', paddingHorizontal: 12 },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: LAYOUT.radiusCard,
    backgroundColor: COLORS.surface,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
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
    color: COLORS.ink,
  },
  price: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: FONTS.numeric,
  },
  productSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.inkMuted,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  metaBadge: {
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metaBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.ink,
  },
});

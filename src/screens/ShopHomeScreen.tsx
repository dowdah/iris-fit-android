import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import LensPreview from '../components/LensPreview';
import SegmentedControl from '../components/segmented-control';
import {
  CATEGORIES,
  formatPriceCents,
  getFeaturedProducts,
  getProductsByCategory,
} from '../data/catalog';
import type { CategoryId, Product } from '../types/catalog';

type ShopHomeScreenProps = {
  onSelectProduct: (product: Product) => void;
  onTryOnProduct: (product: Product) => void;
};

const featuredProducts = getFeaturedProducts();

export default function ShopHomeScreen({ onSelectProduct, onTryOnProduct }: ShopHomeScreenProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>('all');
  const [segmentWidth, setSegmentWidth] = useState(0);

  const categoryIndex = Math.max(
    0,
    CATEGORIES.findIndex((category) => category.id === selectedCategory),
  );
  const visibleProducts = getProductsByCategory(selectedCategory);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          Iris Fit 美瞳馆
        </Text>
        <Text style={styles.subtitle}>离线照片试戴 · 内置精选款式</Text>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>精选推荐</Text>
          <Text style={styles.sectionHint}>预设推荐款式</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.featuredList}
        >
          {featuredProducts.map((product) => (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`查看 ${product.name}`}
              onPress={() => onSelectProduct(product)}
              style={({ pressed }) => [styles.featuredCard, pressed && styles.cardPressed]}
            >
              <View style={styles.featuredTop}>
                <LensPreview
                  lensId={product.lensId}
                  swatchHex={product.swatchHex}
                  ringHex={product.ringHex}
                  size={68}
                />
                <View style={styles.cycleTag}>
                  <Text style={styles.cycleTagText}>{product.wearCycle}</Text>
                </View>
              </View>
              <Text style={styles.featuredName} numberOfLines={1}>
                {product.name}
              </Text>
              <Text style={styles.featuredMeta} numberOfLines={1}>
                {product.toneLabel} · {product.packSpec}
              </Text>
              <View style={styles.featuredBottom}>
                <Text style={styles.price}>{formatPriceCents(product.priceCents)}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`试戴 ${product.name}`}
                  onPress={(event) => {
                    event.stopPropagation();
                    onTryOnProduct(product);
                  }}
                  style={({ pressed }) => [styles.tryChip, pressed && styles.chipPressed]}
                >
                  <Text style={styles.tryChipText}>试戴</Text>
                </Pressable>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>分类浏览</Text>
          <Text style={styles.sectionHint}>{visibleProducts.length} 款</Text>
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
              paddingVertical={10}
              borderRadius={10}
              disableScaleEffect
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

        <View style={styles.productList}>
          {visibleProducts.map((product) => (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`进入 ${product.name} 详情`}
              onPress={() => onSelectProduct(product)}
              style={({ pressed }) => [styles.productCard, pressed && styles.cardPressed]}
            >
              <LensPreview
                lensId={product.lensId}
                swatchHex={product.swatchHex}
                ringHex={product.ringHex}
                size={76}
              />
              <View style={styles.productBody}>
                <View style={styles.productTitleRow}>
                  <Text style={styles.productName}>{product.name}</Text>
                  <Text style={styles.price}>{formatPriceCents(product.priceCents)}</Text>
                </View>
                <Text style={styles.productSubtitle} numberOfLines={2}>
                  {product.subtitle}
                </Text>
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
                    onPress={(event) => {
                      event.stopPropagation();
                      onTryOnProduct(product);
                    }}
                    style={({ pressed }) => [styles.tryButton, pressed && styles.chipPressed]}
                  >
                    <Text style={styles.tryButtonText}>照片试戴</Text>
                  </Pressable>
                </View>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#f6f8f9',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 18,
  },
  header: {
    gap: 4,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: '#162125',
  },
  subtitle: {
    fontSize: 13,
    color: '#5a6b72',
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#162125',
  },
  sectionHint: {
    fontSize: 12,
    color: '#677880',
  },
  featuredList: {
    gap: 12,
    paddingRight: 4,
  },
  featuredCard: {
    width: 176,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: '#e4eaed',
  },
  featuredTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cycleTag: {
    borderRadius: 999,
    backgroundColor: '#eef3f5',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  cycleTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#394b52',
  },
  featuredName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#162125',
  },
  featuredMeta: {
    fontSize: 12,
    color: '#5a6b72',
  },
  featuredBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  price: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1b646d',
  },
  tryChip: {
    borderRadius: 8,
    backgroundColor: '#1b646d',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  tryChipText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  segmentContainer: {
    marginVertical: -12,
  },
  segmentLabel: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '500',
    color: '#52636a',
  },
  segmentLabelActive: {
    color: '#162125',
    fontWeight: '700',
  },
  productList: {
    gap: 12,
    marginTop: 4,
  },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    padding: 14,
    borderWidth: 1,
    borderColor: '#e4eaed',
  },
  cardPressed: {
    opacity: 0.9,
  },
  chipPressed: {
    opacity: 0.8,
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
    fontWeight: '700',
    color: '#162125',
  },
  productSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#5a6b72',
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
    borderRadius: 6,
    backgroundColor: '#f1f5f6',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  metaBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#42545c',
  },
  tryButton: {
    borderRadius: 8,
    backgroundColor: '#e4f1f2',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  tryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#144e55',
  },
});

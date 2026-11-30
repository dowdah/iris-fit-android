import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import LensPreview from '../components/LensPreview';
import { formatPriceCents } from '../data/catalog';
import type { Product } from '../types/catalog';

type ProductDetailScreenProps = {
  product: Product;
  onBack: () => void;
  onTryOn: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  cartFeedback: string | null;
  onOpenCart: () => void;
};

export default function ProductDetailScreen({
  product,
  onBack,
  onTryOn,
  onAddToCart,
  cartFeedback,
  onOpenCart,
}: ProductDetailScreenProps) {
  const specs = [
    { label: '佩戴周期', value: product.wearCycle },
    { label: '包装规格', value: product.packSpec },
    { label: '总直径', value: product.diameterMm },
    { label: '着色直径', value: product.graphicDiameterMm },
    { label: '含水量', value: product.waterContent },
    { label: '基弧', value: product.baseCurveMm },
    { label: '试戴纹理', value: product.lensId === 'brown' ? '棕色镜片' : '灰色镜片' },
    { label: '色彩定位', value: product.toneLabel },
  ];

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回商城"
          onPress={onBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Text style={styles.backText}>‹ 返回</Text>
        </Pressable>
        <Text style={styles.topTitle} numberOfLines={1}>
          商品详情
        </Text>
        <View style={styles.topSpacer} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <LensPreview
            lensId={product.lensId}
            swatchHex={product.swatchHex}
            ringHex={product.ringHex}
            size={140}
          />
          <View style={styles.heroInfo}>
            <View style={styles.pillRow}>
              <View style={styles.pill}>
                <Text style={styles.pillText}>{product.wearCycle}</Text>
              </View>
              <View style={styles.pill}>
                <Text style={styles.pillText}>{product.packSpec}</Text>
              </View>
              <View style={styles.pill}>
                <Text style={styles.pillText}>{product.toneLabel}</Text>
              </View>
            </View>
            <Text accessibilityRole="header" style={styles.name}>
              {product.name}
            </Text>
            <Text style={styles.subtitle}>{product.subtitle}</Text>
            <Text style={styles.price}>{formatPriceCents(product.priceCents)}</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>镜片参数</Text>
          <View style={styles.specGrid}>
            {specs.map((item) => (
              <View key={item.label} style={styles.specItem}>
                <Text style={styles.specLabel}>{item.label}</Text>
                <Text style={styles.specValue}>{item.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>款式介绍</Text>
          <Text style={styles.description}>{product.description}</Text>
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>
              照片试戴仅预览镜片外观，不判断实际佩戴是否合适。照片默认在手机本地处理，不上云保存。
            </Text>
          </View>
        </View>
      </ScrollView>

      {cartFeedback && (
        <View style={styles.feedbackBar}>
          <Text style={styles.feedbackText} numberOfLines={1}>
            {cartFeedback}
          </Text>
          <Pressable accessibilityRole="button" onPress={onOpenCart}>
            <Text style={styles.feedbackAction}>去购物车</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`照片试戴 ${product.name}`}
          onPress={() => onTryOn(product)}
          style={({ pressed }) => [styles.tryButton, pressed && styles.pressed]}
        >
          <Text style={styles.tryButtonText}>照片试戴</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`将 ${product.name} 加入购物车`}
          onPress={() => onAddToCart(product)}
          style={({ pressed }) => [styles.cartButton, pressed && styles.pressed]}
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
    backgroundColor: '#f6f8f9',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d7dfe2',
  },
  backButton: {
    minWidth: 68,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1b646d',
  },
  topTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: '#162125',
  },
  topSpacer: {
    minWidth: 68,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 24,
  },
  heroCard: {
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: '#ffffff',
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: '#e4eaed',
  },
  heroInfo: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 6,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  pill: {
    borderRadius: 999,
    backgroundColor: '#edf3f4',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#394b52',
  },
  name: {
    fontSize: 22,
    fontWeight: '700',
    color: '#162125',
    marginTop: 4,
  },
  subtitle: {
    fontSize: 14,
    color: '#5a6b72',
    textAlign: 'center',
  },
  price: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1b646d',
    marginTop: 4,
  },
  card: {
    borderRadius: 16,
    backgroundColor: '#ffffff',
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#e4eaed',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#162125',
  },
  specGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  specItem: {
    width: '47%',
    borderRadius: 10,
    backgroundColor: '#f6f8f9',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  specLabel: {
    fontSize: 12,
    color: '#677880',
  },
  specValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#162125',
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    color: '#33434a',
  },
  noticeBox: {
    borderRadius: 10,
    backgroundColor: '#eef5f6',
    padding: 12,
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#325158',
  },
  feedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#162125',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  feedbackText: {
    flex: 1,
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '500',
  },
  feedbackAction: {
    color: '#8de0ea',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#d7dfe2',
  },
  tryButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e4f1f2',
  },
  tryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#144e55',
  },
  cartButton: {
    flex: 1.3,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1b646d',
  },
  cartButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  pressed: {
    opacity: 0.85,
  },
});

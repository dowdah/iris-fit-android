import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { useCart, type CartAddResult } from '../cart/CartContext';
import { cartItemKey, getCartQuantity } from '../cart/cartLogic';
import { MAX_ITEM_QUANTITY } from '../commerceRules';
import { COLORS, LAYOUT } from '../theme/tokens';
import type { Product } from '../types/catalog';
import { Pressable } from './pressable';
import ProductVariantOptions from './ProductVariantOptions';
import { AppButton, BottomSheet } from './ui';

type AddToCartButtonProps = {
  product: Product;
  variantId?: string;
  onSelectVariant?: (variantId: string) => void;
  onAddToCart: (product: Product, variantId?: string) => CartAddResult;
  waitingForComparison?: boolean;
  style?: StyleProp<ViewStyle>;
  primary?: boolean;
};

export default function AddToCartButton({
  product, variantId, onSelectVariant, onAddToCart, waitingForComparison, style, primary,
}: AddToCartButtonProps) {
  const { items, hydrated } = useCart();
  const [addedKey, setAddedKey] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ productId: string; variantId?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const variants = product.variants ?? [];
  const selected = variants.find((variant) => variant.id === variantId && variant.available !== false);
  const pickerOpen = picker !== null && picker.productId === product.id && variants.length > 0;
  const pending = variants.find((variant) => variant.id === picker?.variantId && variant.available !== false);
  const isAtLimit = (id?: string) => getCartQuantity(items, product.id, id) >= MAX_ITEM_QUANTITY;
  const noStock = variants.length > 0 && !variants.some((variant) => variant.available !== false);
  const needsVariant = variants.length > 0 && !selected;
  const atLimit = !needsVariant && isAtLimit(selected?.id);
  const switchingVariantPicker = waitingForComparison && needsVariant;
  const disabled = !hydrated || atLimit || noStock || switchingVariantPicker;
  const limitLabel = `已达 ${MAX_ITEM_QUANTITY} 件`;
  const label = !hydrated ? '正在读取购物车' : noStock ? '暂不可购'
    : atLimit ? limitLabel : switchingVariantPicker ? '正在切换款式' : needsVariant ? '选择规格' : '加入购物车';
  const displayKey = cartItemKey(product.id, selected?.id);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function add(id?: string) {
    if (onAddToCart(product, id) !== 'added') return false;
    setAddedKey(id && !onSelectVariant ? displayKey : cartItemKey(product.id, id));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      setAddedKey(null);
    }, 1250);
    return true;
  }

  const confirmDisabled = !hydrated || !pending || isAtLimit(pending?.id);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={disabled || needsVariant ? `${product.name}，${label}` : `将 ${product.name} 加入购物车`}
        accessibilityState={{ disabled, busy: !hydrated || switchingVariantPicker }}
        disabled={disabled}
        pressAnimation={{ scale: 0.96, useSpring: true }}
        feedback={{ haptic: false }}
        onPress={() => {
          if (needsVariant) setPicker({ productId: product.id });
          else add(selected?.id);
        }}
        style={[styles.button, primary && styles.primary, style]}
      >
        <Text style={[styles.label, primary && styles.primaryLabel]}>
          {addedKey === displayKey ? '已加入' : label}
        </Text>
      </Pressable>

      <BottomSheet
        visible={pickerOpen}
        onClose={() => setPicker(null)}
        title="选择规格"
        footer={(
          <AppButton
            label="加入购物车"
            onPress={() => {
              if (!pending || isAtLimit(pending.id) || !add(pending.id)) return;
              onSelectVariant?.(pending.id);
              setPicker(null);
            }}
            disabled={confirmDisabled}
            fullWidth
          />
        )}
      >
        <Text style={styles.productName}>{product.name}</Text>
        <ScrollView style={styles.options} contentContainerStyle={styles.optionsContent}>
          <ProductVariantOptions
            variants={variants}
            selectedId={pending?.id}
            onSelect={(id) => setPicker({ productId: product.id, variantId: id })}
            isAtLimit={isAtLimit}
          />
        </ScrollView>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: COLORS.surfaceWarm,
  },
  primary: { backgroundColor: COLORS.ink },
  label: { fontSize: 14, fontWeight: '800', color: COLORS.ink, textAlign: 'center' },
  primaryLabel: { color: COLORS.onStage },
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.52)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '78%', gap: 12, paddingHorizontal: 18, paddingTop: 14,
    backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  titleBlock: { flex: 1, gap: 4 },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.ink },
  productName: { fontSize: 14, color: COLORS.inkMuted },
  close: { minHeight: LAYOUT.minTouchTarget, paddingHorizontal: 12, justifyContent: 'center' },
  options: { flexGrow: 0, flexShrink: 1 },
  optionsContent: { paddingVertical: 2 },
  confirm: { borderRadius: LAYOUT.radiusButton },
  confirmDisabled: { backgroundColor: COLORS.surfaceMuted, opacity: 0.65 },
});

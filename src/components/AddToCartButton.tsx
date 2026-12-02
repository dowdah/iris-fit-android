import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { useCart, type CartAddResult } from '../cart/CartContext';
import { getCartQuantity } from '../cart/cartLogic';
import { MAX_ITEM_QUANTITY } from '../commerceRules';
import { COLORS } from '../theme/tokens';
import type { Product } from '../types/catalog';
import { Pressable } from './pressable';

type AddToCartButtonProps = {
  product: Product;
  onAddToCart: (product: Product) => CartAddResult;
  style?: StyleProp<ViewStyle>;
  primary?: boolean;
};

export default function AddToCartButton({ product, onAddToCart, style, primary }: AddToCartButtonProps) {
  const { items, hydrated } = useCart();
  const [added, setAdded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const atLimit = getCartQuantity(items, product.id) >= MAX_ITEM_QUANTITY;
  const disabled = !hydrated || atLimit;
  const limitLabel = `已达 ${MAX_ITEM_QUANTITY} 件`;
  const label = !hydrated ? '正在读取购物车' : atLimit ? limitLabel : '加入购物车';

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={disabled ? `${product.name}，${label}` : `将 ${product.name} 加入购物车`}
      accessibilityState={{ disabled, busy: !hydrated }}
      disabled={disabled}
      pressAnimation={{ scale: 0.96, useSpring: true }}
      feedback={{ haptic: false }}
      onPress={() => {
        if (onAddToCart(product) !== 'added') return;
        setAdded(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          setAdded(false);
        }, 1250);
      }}
      style={[styles.button, primary && styles.primary, style]}
    >
      <Text style={[styles.label, primary && styles.primaryLabel]}>{added ? '已加入' : label}</Text>
    </Pressable>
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
    backgroundColor: COLORS.lightAccentSoft,
  },
  primary: { backgroundColor: COLORS.lightAccent },
  label: { fontSize: 14, fontWeight: '800', color: COLORS.lightTextPrimary, textAlign: 'center' },
  primaryLabel: { color: COLORS.darkTextPrimary },
});

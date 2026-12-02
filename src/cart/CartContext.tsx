import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { Product } from '../types/catalog';
import {
  type CartItemRecord,
  type CartSummary,
  clearCartItems,
  removeCartItem,
  setCartItemQuantity,
  summarizeCart,
  tryAddCartItem,
} from './cartLogic';
import { createCartPersistenceQueue, loadPersistedCart } from './cartStorage';

type CartContextValue = {
  items: readonly CartItemRecord[];
  summary: CartSummary;
  hydrated: boolean;
  addItem: (productId: string) => CartAddResult;
  incrementItem: (productId: string) => CartAddResult;
  decrementItem: (productId: string) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
};

export type CartAddResult = 'added' | 'limit' | 'unavailable' | 'loading';

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children, productsById, catalogHydrated }: {
  children: ReactNode;
  productsById: Readonly<Record<string, Product>>;
  catalogHydrated: boolean;
}) {
  const [items, setItems] = useState<CartItemRecord[]>([]);
  const [storageHydrated, setStorageHydrated] = useState(false);

  const productsByIdRef = useRef(productsById);
  productsByIdRef.current = productsById;
  const catalogHydratedRef = useRef(catalogHydrated);
  catalogHydratedRef.current = catalogHydrated;

  const itemsRef = useRef<CartItemRecord[]>([]);
  const storageHydratedRef = useRef(false);
  const earlyOpsRef = useRef<Array<(prev: readonly CartItemRecord[]) => CartItemRecord[]>>([]);
  const persistenceQueue = useMemo(() => createCartPersistenceQueue(), []);

  useEffect(() => {
    let active = true;

    void loadPersistedCart().then((persisted) => {
      if (!active) return;
      let merged = persisted;
      const pendingOps = earlyOpsRef.current;
      for (const op of pendingOps) {
        merged = op(merged);
      }
      earlyOpsRef.current = [];
      itemsRef.current = merged;
      storageHydratedRef.current = true;
      setItems(merged);
      setStorageHydrated(true);

      if (pendingOps.length > 0) {
        persistenceQueue.enqueue(merged);
      }
    });

    return () => {
      active = false;
    };
  }, [persistenceQueue]);

  const applyMutation = useCallback(
    (
      op: (prev: readonly CartItemRecord[]) => CartItemRecord[],
      hapticStyle: ImpactFeedbackStyle = ImpactFeedbackStyle.Light,
    ) => {
      const current = itemsRef.current;
      const next = op(current);
      if (next.length === current.length && next.every((item, index) => item === current[index])) return;
      itemsRef.current = next;
      setItems(next);
      void impactAsync(hapticStyle).catch(() => {});

      if (storageHydratedRef.current) {
        persistenceQueue.enqueue(next);
      } else {
        earlyOpsRef.current.push(op);
      }
    },
    [persistenceQueue],
  );

  const addQuantity = useCallback(
    (productId: string, hapticStyle: ImpactFeedbackStyle): CartAddResult => {
      if (!storageHydratedRef.current || !catalogHydratedRef.current) return 'loading';
      const result = tryAddCartItem(itemsRef.current, productId, productsByIdRef.current);
      if (result.status === 'added') applyMutation(() => result.items, hapticStyle);
      return result.status;
    },
    [applyMutation],
  );

  const addItem = useCallback(
    (productId: string) => addQuantity(productId, ImpactFeedbackStyle.Medium),
    [addQuantity],
  );

  const incrementItem = useCallback(
    (productId: string) => addQuantity(productId, ImpactFeedbackStyle.Light),
    [addQuantity],
  );

  const decrementItem = useCallback(
    (productId: string) => {
      applyMutation((prev) => {
        const current = prev.find((item) => item.productId === productId);
        if (!current) return [...prev];
        return setCartItemQuantity(prev, productId, current.quantity - 1, productsByIdRef.current);
      });
    },
    [applyMutation],
  );

  const removeItem = useCallback(
    (productId: string) => {
      applyMutation((prev) => removeCartItem(prev, productId));
    },
    [applyMutation],
  );

  const clearCart = useCallback(() => {
    applyMutation(() => clearCartItems());
  }, [applyMutation]);

  const summary = useMemo(() => summarizeCart(items, productsById), [items, productsById]);
  const hydrated = storageHydrated && catalogHydrated;

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      summary,
      hydrated,
      addItem,
      incrementItem,
      decrementItem,
      removeItem,
      clearCart,
    }),
    [items, summary, hydrated, addItem, incrementItem, decrementItem, removeItem, clearCart],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}

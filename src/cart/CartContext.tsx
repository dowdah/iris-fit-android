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

import { CATALOG_BY_ID } from '../data/catalog';
import {
  type CartItemRecord,
  type CartSummary,
  addCartItem,
  clearCartItems,
  removeCartItem,
  setCartItemQuantity,
  summarizeCart,
} from './cartLogic';
import { createCartPersistenceQueue, loadPersistedCart } from './cartStorage';

type CartContextValue = {
  items: readonly CartItemRecord[];
  summary: CartSummary;
  hydrated: boolean;
  addItem: (productId: string) => void;
  incrementItem: (productId: string) => void;
  decrementItem: (productId: string) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItemRecord[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const itemsRef = useRef<CartItemRecord[]>([]);
  const hydratedRef = useRef(false);
  const earlyOpsRef = useRef<Array<(prev: readonly CartItemRecord[]) => CartItemRecord[]>>([]);
  const persistenceQueue = useMemo(() => createCartPersistenceQueue(), []);

  useEffect(() => {
    let active = true;

    void loadPersistedCart(CATALOG_BY_ID).then((persisted) => {
      if (!active) return;
      let merged = persisted;
      const pendingOps = earlyOpsRef.current;
      for (const op of pendingOps) {
        merged = op(merged);
      }
      earlyOpsRef.current = [];
      itemsRef.current = merged;
      hydratedRef.current = true;
      setItems(merged);
      setHydrated(true);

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
      void impactAsync(hapticStyle).catch(() => {});
      const next = op(itemsRef.current);
      itemsRef.current = next;
      setItems(next);

      if (hydratedRef.current) {
        persistenceQueue.enqueue(next);
      } else {
        earlyOpsRef.current.push(op);
      }
    },
    [persistenceQueue],
  );

  const addItem = useCallback(
    (productId: string) => {
      applyMutation(
        (prev) => addCartItem(prev, productId, CATALOG_BY_ID, 1),
        ImpactFeedbackStyle.Medium,
      );
    },
    [applyMutation],
  );

  const incrementItem = useCallback(
    (productId: string) => {
      applyMutation((prev) => addCartItem(prev, productId, CATALOG_BY_ID, 1));
    },
    [applyMutation],
  );

  const decrementItem = useCallback(
    (productId: string) => {
      applyMutation((prev) => {
        const current = prev.find((item) => item.productId === productId);
        if (!current) return [...prev];
        return setCartItemQuantity(prev, productId, current.quantity - 1, CATALOG_BY_ID);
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

  const summary = useMemo(() => summarizeCart(items, CATALOG_BY_ID), [items]);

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

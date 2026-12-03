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

import { normalizeNewProfileName, type CheckoutQuote, type DeliveryAddress, type DeliveryAddressInput } from '../orders/orderLogic';
import type { Product } from '../types/catalog';
import {
  EMPTY_COMMERCE_SNAPSHOT,
  cancelOrder,
  changeDefaultDeliveryAddress,
  prepareAddressSave,
  prepareSimulatedCheckout,
  prepareSimulatedReorder,
  removeDeliveryAddress,
  toggleFavoriteProduct,
  type CommerceSnapshot,
  type ReorderSimulatedOrderResult,
  type SubmitSimulatedOrderResult,
} from './cartCommerce';
import {
  type CartItemRecord,
  type CartSummary,
  clearCartItems,
  getCartQuantity,
  removeCartItem,
  setCartItemQuantity,
  summarizeCart,
  tryAddCartItem,
} from './cartLogic';
import { createCartStorage } from './cartStorage';

export type CartAddResult = 'added' | 'limit' | 'unavailable' | 'loading';
export type CommerceStatus = 'loading' | 'ready' | 'error';

type CartContextValue = CommerceSnapshot & {
  summary: CartSummary;
  hydrated: boolean;
  commerceStatus: CommerceStatus;
  commerceSaving: boolean;
  isCommerceSaving: () => boolean;
  addItem: (productId: string, variantId?: string) => CartAddResult;
  incrementItem: (productId: string, variantId?: string) => CartAddResult;
  decrementItem: (productId: string, variantId?: string) => void;
  removeItem: (productId: string, variantId?: string) => void;
  clearCart: () => void;
  retryCommerceStorage: () => void;
  saveProfileName: (name: string) => Promise<boolean>;
  toggleFavorite: (productId: string) => Promise<boolean>;
  saveAddress: (input: DeliveryAddressInput) => Promise<DeliveryAddress | null>;
  removeAddress: (id: string) => Promise<boolean>;
  setDefaultAddress: (id: string) => Promise<boolean>;
  cancelSimulatedOrder: (id: string) => Promise<boolean>;
  reorderSimulatedOrder: (id: string) => Promise<ReorderSimulatedOrderResult>;
  submitSimulatedOrder: (quote: CheckoutQuote, addressId: string) => Promise<SubmitSimulatedOrderResult>;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children, productsById, catalogHydrated, accountId, accountName = '' }: {
  children: ReactNode;
  productsById: Readonly<Record<string, Product>>;
  catalogHydrated: boolean;
  accountId?: string;
  accountName?: string;
}) {
  const [snapshot, setSnapshot] = useState(EMPTY_COMMERCE_SNAPSHOT);
  const [commerceStatus, setCommerceStatus] = useState<CommerceStatus>('loading');
  const [commerceSaving, setCommerceSaving] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const snapshotRef = useRef(snapshot);
  const commerceStatusRef = useRef<CommerceStatus>('loading');
  const productsByIdRef = useRef(productsById);
  const catalogHydratedRef = useRef(catalogHydrated);
  const committingRef = useRef(false);
  const storage = useMemo(() => createCartStorage(accountId), [accountId]);
  const isCommerceSaving = useCallback(() => committingRef.current, []);

  productsByIdRef.current = productsById;
  catalogHydratedRef.current = catalogHydrated;

  const publish = useCallback((next: CommerceSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const updateStatus = useCallback((status: CommerceStatus) => {
    commerceStatusRef.current = status;
    setCommerceStatus(status);
  }, []);

  useEffect(() => {
    let active = true;
    void storage.load().then((persisted) => {
      if (!active) return;
      publish(persisted);
      updateStatus('ready');
    }).catch(() => {
      if (active) updateStatus('error');
    });
    return () => { active = false; };
  }, [loadAttempt, publish, storage, updateStatus]);

  const retryCommerceStorage = useCallback(() => {
    if (commerceStatusRef.current !== 'error') return;
    updateStatus('loading');
    setLoadAttempt(attempt => attempt + 1);
  }, [updateStatus]);

  const applyMutation = useCallback(
    (
      op: (prev: readonly CartItemRecord[]) => CartItemRecord[],
      hapticStyle: ImpactFeedbackStyle = ImpactFeedbackStyle.Light,
    ) => {
      if (commerceStatusRef.current !== 'ready' || committingRef.current) return;
      const current = snapshotRef.current;
      const items = op(current.items);
      if (items.length === current.items.length
        && items.every((item, index) => item === current.items[index])) return;
      const next = { ...current, items };
      publish(next);
      storage.enqueueCartUpdate(next);
      void impactAsync(hapticStyle).catch(() => {});
    },
    [publish, storage],
  );

  const addQuantity = useCallback((
    productId: string,
    variantId: string | undefined,
    hapticStyle: ImpactFeedbackStyle,
    allowExistingBase: boolean,
  ): CartAddResult => {
    if (commerceStatusRef.current !== 'ready' || !catalogHydratedRef.current || committingRef.current) {
      return 'loading';
    }
    const result = tryAddCartItem(
      snapshotRef.current.items, productId, productsByIdRef.current, variantId, allowExistingBase,
    );
    if (result.status === 'added') applyMutation(() => result.items, hapticStyle);
    return result.status;
  }, [applyMutation]);

  const addItem = useCallback(
    (productId: string, variantId?: string) => addQuantity(productId, variantId, ImpactFeedbackStyle.Medium, false),
    [addQuantity],
  );

  const incrementItem = useCallback(
    (productId: string, variantId?: string) => addQuantity(productId, variantId, ImpactFeedbackStyle.Light, true),
    [addQuantity],
  );

  const decrementItem = useCallback((productId: string, variantId?: string) => {
    applyMutation((prev) => {
      const quantity = getCartQuantity(prev, productId, variantId);
      if (quantity === 0) return [...prev];
      return setCartItemQuantity(prev, productId, quantity - 1, productsByIdRef.current, variantId);
    });
  }, [applyMutation]);

  const removeItem = useCallback((productId: string, variantId?: string) => {
    applyMutation((prev) => removeCartItem(prev, productId, variantId));
  }, [applyMutation]);

  const clearCart = useCallback(() => {
    applyMutation(() => clearCartItems());
  }, [applyMutation]);

  // Publish durable changes only after the complete commerce snapshot is stored.
  const commit = useCallback(async (next: CommerceSnapshot): Promise<boolean> => {
    committingRef.current = true;
    setCommerceSaving(true);
    try {
      await storage.commit(next);
      publish(next);
      return true;
    } catch {
      return false;
    } finally {
      committingRef.current = false;
      setCommerceSaving(false);
    }
  }, [publish, storage]);

  const canCommit = useCallback(() => commerceStatusRef.current === 'ready' && !committingRef.current, []);

  const toggleFavorite = useCallback(async (productId: string): Promise<boolean> => {
    if (!canCommit()) return false;
    const products = catalogHydratedRef.current ? productsByIdRef.current : {};
    const next = toggleFavoriteProduct(snapshotRef.current, productId, products);
    return next !== null && await commit(next);
  }, [canCommit, commit]);

  const saveProfileName = useCallback(async (name: string): Promise<boolean> => {
    const profileName = normalizeNewProfileName(name);
    if (profileName === null || !canCommit()) return false;
    const current = snapshotRef.current;
    if (profileName === current.profileName) return true;
    return commit({ ...current, profileName });
  }, [canCommit, commit]);

  const saveAddress = useCallback(async (input: DeliveryAddressInput): Promise<DeliveryAddress | null> => {
    if (!canCommit()) return null;
    const current = snapshotRef.current;
    const prepared = prepareAddressSave(current, input, Date.now());
    if (!prepared) return null;
    if (prepared.snapshot !== current && !(await commit(prepared.snapshot))) return null;
    return prepared.address;
  }, [canCommit, commit]);

  const removeAddress = useCallback(async (id: string): Promise<boolean> => {
    if (!canCommit()) return false;
    const next = removeDeliveryAddress(snapshotRef.current, id);
    return next !== null && await commit(next);
  }, [canCommit, commit]);

  const setDefaultAddress = useCallback(async (id: string): Promise<boolean> => {
    if (!canCommit()) return false;
    const current = snapshotRef.current;
    const next = changeDefaultDeliveryAddress(current, id);
    return next !== null && (next === current || await commit(next));
  }, [canCommit, commit]);

  const cancelSimulatedOrder = useCallback(async (id: string): Promise<boolean> => {
    if (!canCommit()) return false;
    const current = snapshotRef.current;
    const next = cancelOrder(current, id, Date.now());
    return next !== null && (next === current || await commit(next));
  }, [canCommit, commit]);

  const reorderSimulatedOrder = useCallback(async (id: string): Promise<ReorderSimulatedOrderResult> => {
    if (committingRef.current) return { status: 'busy' };
    const products = productsByIdRef.current;
    if (!canCommit() || !catalogHydratedRef.current || Object.keys(products).length === 0) {
      return { status: 'unavailable' };
    }
    const prepared = prepareSimulatedReorder(snapshotRef.current, id, products);
    if (prepared.status === 'missing') return { status: 'unavailable' };
    if (prepared.status === 'empty') return prepared;
    if (!(await commit(prepared.snapshot))) return { status: 'save-failed' };
    return { status: 'added', addedQuantity: prepared.addedQuantity, skippedQuantity: prepared.skippedQuantity };
  }, [canCommit, commit]);

  const submitSimulatedOrder = useCallback(async (quote: CheckoutQuote, addressId: string): Promise<SubmitSimulatedOrderResult> => {
    if (committingRef.current) return { status: 'busy' };
    if (commerceStatusRef.current !== 'ready' || !catalogHydratedRef.current) return { status: 'unavailable' };
    const current = snapshotRef.current;
    const latestSummary = summarizeCart(current.items, productsByIdRef.current);
    const prepared = prepareSimulatedCheckout(current, latestSummary, quote, Date.now(), addressId, accountName);
    if (prepared.status !== 'prepared') return prepared;
    const saved = await commit(prepared.snapshot);
    return saved ? { status: 'placed', order: prepared.order } : { status: 'save-failed' };
  }, [accountName, commit]);

  const summary = useMemo(() => summarizeCart(snapshot.items, productsById), [snapshot.items, productsById]);
  const hydrated = commerceStatus === 'ready' && catalogHydrated;

  const value = useMemo<CartContextValue>(() => ({
    ...snapshot,
    summary,
    hydrated,
    commerceStatus,
    commerceSaving,
    isCommerceSaving,
    addItem,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
    retryCommerceStorage,
    saveProfileName,
    toggleFavorite,
    saveAddress,
    removeAddress,
    setDefaultAddress,
    cancelSimulatedOrder,
    reorderSimulatedOrder,
    submitSimulatedOrder,
  }), [
    snapshot, summary, hydrated, commerceStatus, commerceSaving, isCommerceSaving, addItem, incrementItem,
    decrementItem, removeItem, clearCart, retryCommerceStorage, saveProfileName, toggleFavorite, saveAddress, removeAddress,
    setDefaultAddress, cancelSimulatedOrder, reorderSimulatedOrder, submitSimulatedOrder,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}

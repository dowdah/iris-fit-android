import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { AppState, BackHandler, StyleSheet, ToastAndroid, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import IrisFit, { type TryOnPhotoPickerResult } from './modules/iris-fit/src/IrisFitModule';
import { CartProvider, useCart } from './src/cart/CartContext';
import { CatalogProvider, useCatalog } from './src/catalog/CatalogContext';
import BottomTabBar, { type AppTab } from './src/components/BottomTabBar';
import MorphToast from './src/components/MorphToast';
import { PressableProvider } from './src/components/pressable';
import { getProductById } from './src/data/catalog';
import CartScreen from './src/screens/CartScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import ShopHomeScreen from './src/screens/ShopHomeScreen';
import TryOnScreen from './src/screens/TryOnScreen';
import {
  getDetailEnterAnimation,
  getTabEnterAnimation,
  useAppReducedMotion,
} from './src/theme/motion';
import { COLORS, SPRINGS } from './src/theme/tokens';
import { discardCachedPhoto } from './src/tryOnInput';
import {
  clearPendingTryOnContext,
  consumePendingTryOnContext,
  type PendingTryOnContext,
} from './src/tryOnRecovery';
import type { Product } from './src/types/catalog';

type AppRoute =
  | { screen: AppTab }
  | { screen: 'detail'; productId: string }
  | (PendingTryOnContext & {
      screen: 'tryon';
      recoveredPhotoUri?: string;
      recoveryNotice?: string;
    });

type ToastState = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

function IrisFitShell() {
  const reducedMotion = useAppReducedMotion();
  const { catalog, productsById, hydrated: catalogHydrated } = useCatalog();
  const { summary, addItem } = useCart();
  const [route, setRoute] = useState<AppRoute>({ screen: 'shop' });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const userStartedActionRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const product = 'productId' in route ? getProductById(productsById, route.productId) : undefined;

  const clearToast = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (nextToast: ToastState) => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
      setToast(nextToast);
      noticeTimerRef.current = setTimeout(() => {
        noticeTimerRef.current = null;
        setToast(null);
      }, 3200);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      catalogHydrated &&
      catalog !== null &&
      (route.screen === 'detail' || route.screen === 'tryon') &&
      !product
    ) {
      setRoute({ screen: 'shop' });
      showToast({ message: '该商品已从云端下架，已返回商城。' });
    }
  }, [catalogHydrated, catalog, route.screen, product, showToast]);

  useEffect(() => {
    let active = true;
    let handled = false;
    let recovery = Promise.resolve();

    function handleRecoveryError(context: PendingTryOnContext | null) {
      if (context) {
        setRoute({
          screen: 'tryon',
          ...context,
          recoveryNotice: '无法恢复相册照片，请重新选图。',
        });
      } else {
        ToastAndroid.show('无法恢复本次试戴，请重新选择商品。', ToastAndroid.LONG);
      }
    }

    async function discardNativePendingPhoto() {
      try {
        const stale = await IrisFit.getPendingTryOnPhoto?.();
        const uri = stale && 'assets' in stale ? stale.assets?.[0]?.uri : undefined;
        discardCachedPhoto(uri ?? null);
      } catch {
        // Ignore best-effort cleanup of abandoned native picker results.
      }
    }

    async function recoverPendingPhoto(fromNativeEvent = false) {
      if (!active) return;
      if (handled || userStartedActionRef.current) {
        if (fromNativeEvent) await discardNativePendingPhoto();
        return;
      }
      let pending: TryOnPhotoPickerResult | ImagePicker.ImagePickerResult | ImagePicker.ImagePickerErrorResult | null;
      try {
        pending = (await IrisFit.getPendingTryOnPhoto?.()) ?? (await ImagePicker.getPendingResultAsync());
      } catch {
        if (!active || userStartedActionRef.current) return;
        handled = true;
        userStartedActionRef.current = true;
        handleRecoveryError(consumePendingTryOnContext());
        return;
      }
      if (!pending) return;
      handled = true;

      const canceled = 'canceled' in pending && pending.canceled;
      const uri = 'assets' in pending ? pending.assets?.[0]?.uri : undefined;
      if (!active || userStartedActionRef.current) {
        discardCachedPhoto(uri ?? null);
        return;
      }
      userStartedActionRef.current = true;
      const context = consumePendingTryOnContext();
      if (context && (uri || canceled)) {
        setRoute({ screen: 'tryon', ...context, recoveredPhotoUri: uri });
      } else {
        discardCachedPhoto(uri ?? null);
        if (!canceled) handleRecoveryError(context);
      }
    }

    function checkForPendingPhoto(fromNativeEvent = false) {
      recovery = recovery.then(() => recoverPendingPhoto(fromNativeEvent));
    }

    // The Activity can restart underneath the picker before a result is available.
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkForPendingPhoto(false);
    });
    const photoSubscription = IrisFit.getPendingTryOnPhoto
      ? IrisFit.addListener('onPendingTryOnPhoto', () => checkForPendingPhoto(true))
      : undefined;
    checkForPendingPhoto(false);

    return () => {
      active = false;
      appStateSubscription.remove();
      photoSubscription?.remove();
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.screen === 'shop' || route.screen === 'tryon') return false;
      clearToast();
      setRoute({ screen: 'shop' });
      return true;
    });
    return () => subscription.remove();
  }, [route.screen, clearToast]);

  function markUserAction() {
    if (userStartedActionRef.current) return;
    userStartedActionRef.current = true;
    clearPendingTryOnContext();
    void (async () => {
      try {
        const stale =
          (await IrisFit.getPendingTryOnPhoto?.()) ??
          (await ImagePicker.getPendingResultAsync());
        const uri = stale && 'assets' in stale ? stale.assets?.[0]?.uri : undefined;
        discardCachedPhoto(uri ?? null);
      } catch {
        // Ignore best-effort cleanup of abandoned recovery state.
      }
    })();
  }

  function openProductDetail(productId: string) {
    markUserAction();
    clearToast();
    setRoute({ screen: 'detail', productId });
  }

  function enterTryOn(selectedProduct: Product, source: PendingTryOnContext['source']) {
    markUserAction();
    clearToast();
    setRoute({ screen: 'tryon', productId: selectedProduct.id, source });
  }

  function openTab(tab: AppTab) {
    markUserAction();
    clearToast();
    setRoute({ screen: tab });
  }

  function handleAddToCart(selectedProduct: Product) {
    addItem(selectedProduct.id);
    showToast({
      message: `已加入购物车：${selectedProduct.name}`,
      actionLabel: '去购物车',
      onAction: () => openTab('cart'),
    });
  }

  const showBottomBar = route.screen === 'shop' || route.screen === 'cart';
  const routeKey = product ? `${route.screen}-${product.id}` : route.screen;
  const routeEntering = route.screen === 'detail'
    ? getDetailEnterAnimation(reducedMotion)
    : getTabEnterAnimation(reducedMotion);

  return (
    <PressableProvider
      disableAnimations={reducedMotion}
      defaultPressAnimation={{
        scale: 0.97,
        opacity: 0.94,
        useSpring: true,
        ...SPRINGS.snappy,
      }}
      defaultFeedback={{ haptic: true, hapticType: 'light' }}
    >
      <SafeAreaView
        style={styles.container}
        edges={showBottomBar ? ['top', 'left', 'right'] : undefined}
      >
        <View style={styles.body}>
          <Animated.View key={routeKey} entering={routeEntering} style={styles.screenStage}>
            {route.screen === 'detail' && product ? (
              <ProductDetailScreen
                product={product}
                cartCount={summary.totalQuantity}
                onBack={() => openTab('shop')}
                onTryOn={(selectedProduct) => enterTryOn(selectedProduct, 'detail')}
                onAddToCart={handleAddToCart}
                onOpenCart={() => openTab('cart')}
              />
            ) : route.screen === 'tryon' && product ? (
              <TryOnScreen
                product={product}
                source={route.source}
                recoveredPhotoUri={route.recoveredPhotoUri}
                recoveryNotice={route.recoveryNotice}
                onBack={() => {
                  if (route.source === 'cart') openTab('cart');
                  else openProductDetail(route.productId);
                }}
                onCameraOpenChange={setCameraOpen}
                onOpenProductDetail={openProductDetail}
                onAddToCart={handleAddToCart}
              />
            ) : route.screen === 'cart' ? (
              <CartScreen
                onOpenProductDetail={openProductDetail}
                onTryOn={(selectedProduct) => enterTryOn(selectedProduct, 'cart')}
                onBrowseShop={() => openTab('shop')}
              />
            ) : (
              <ShopHomeScreen
                onSelectProduct={(selectedProduct) => openProductDetail(selectedProduct.id)}
                onNotify={(message) => showToast({ message })}
              />
            )}
          </Animated.View>
        </View>

        <MorphToast
          visible={toast !== null}
          message={toast?.message ?? ''}
          actionLabel={toast?.actionLabel}
          onAction={toast?.onAction}
          onDismiss={clearToast}
          suppressed={cameraOpen}
        />

        {showBottomBar && (
          <BottomTabBar
            activeTab={route.screen}
            cartCount={summary.totalQuantity}
            onSelectTab={openTab}
          />
        )}
        <StatusBar style="dark" />
      </SafeAreaView>
    </PressableProvider>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <CatalogProvider>
          <CartProvider>
            <IrisFitShell />
          </CartProvider>
        </CatalogProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.lightBg,
  },
  body: {
    flex: 1,
  },
  screenStage: {
    flex: 1,
  },
});

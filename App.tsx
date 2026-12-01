import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { AppState, BackHandler, StyleSheet, ToastAndroid, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import IrisFit, { type TryOnPhotoPickerResult } from './modules/iris-fit/src/IrisFitModule';
import { CartProvider, useCart } from './src/cart/CartContext';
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
import { consumePendingTryOnContext, type PendingTryOnContext } from './src/tryOnRecovery';
import type { Product } from './src/types/catalog';

type AppRoute =
  | { screen: AppTab }
  | { screen: 'detail'; productId: string }
  | (PendingTryOnContext & {
      screen: 'tryon';
      recoveredPhotoUri?: string;
      recoveryNotice?: string;
    });

function IrisFitShell() {
  const reducedMotion = useAppReducedMotion();
  const { summary, addItem } = useCart();
  const [route, setRoute] = useState<AppRoute>({ screen: 'shop' });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  const userStartedActionRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const product = 'productId' in route ? getProductById(route.productId) : undefined;

  const clearCartNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setCartNotice(null);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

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

    async function recoverPendingPhoto() {
      if (!active || handled || userStartedActionRef.current) return;
      let pending: TryOnPhotoPickerResult | ImagePicker.ImagePickerResult | ImagePicker.ImagePickerErrorResult | null;
      try {
        pending = (await IrisFit.getPendingTryOnPhoto?.()) ?? (await ImagePicker.getPendingResultAsync());
      } catch {
        if (!active || userStartedActionRef.current) return;
        handled = true;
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
      const context = consumePendingTryOnContext();
      if (context && (uri || canceled)) {
        setRoute({ screen: 'tryon', ...context, recoveredPhotoUri: uri });
      } else {
        discardCachedPhoto(uri ?? null);
        if (!canceled) handleRecoveryError(context);
      }
    }

    function checkForPendingPhoto() {
      recovery = recovery.then(recoverPendingPhoto);
    }

    // The Activity can restart underneath the picker before a result is available.
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkForPendingPhoto();
    });
    const photoSubscription = IrisFit.getPendingTryOnPhoto
      ? IrisFit.addListener('onPendingTryOnPhoto', checkForPendingPhoto)
      : undefined;
    checkForPendingPhoto();

    return () => {
      active = false;
      appStateSubscription.remove();
      photoSubscription?.remove();
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.screen === 'shop' || route.screen === 'tryon') return false;
      clearCartNotice();
      setRoute({ screen: 'shop' });
      return true;
    });
    return () => subscription.remove();
  }, [route.screen, clearCartNotice]);

  function openProductDetail(productId: string) {
    userStartedActionRef.current = true;
    clearCartNotice();
    setRoute({ screen: 'detail', productId });
  }

  function enterTryOn(product: Product, source: PendingTryOnContext['source']) {
    userStartedActionRef.current = true;
    clearCartNotice();
    setRoute({ screen: 'tryon', productId: product.id, source });
  }

  function handleAddToCart(product: Product) {
    addItem(product.id);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setCartNotice(`已加入购物车：${product.name}`);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setCartNotice(null);
    }, 3200);
  }

  function openTab(tab: AppTab) {
    userStartedActionRef.current = true;
    clearCartNotice();
    setRoute({ screen: tab });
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
                onTryOn={(product) => enterTryOn(product, 'detail')}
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
                onTryOn={(product) => enterTryOn(product, 'cart')}
                onBrowseShop={() => openTab('shop')}
              />
            ) : (
              <ShopHomeScreen onSelectProduct={(product) => openProductDetail(product.id)} />
            )}
          </Animated.View>
        </View>

        <MorphToast
          visible={cartNotice !== null}
          message={cartNotice}
          actionLabel="去购物车"
          onAction={() => openTab('cart')}
          onDismiss={clearCartNotice}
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
        <CartProvider>
          <IrisFitShell />
        </CartProvider>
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

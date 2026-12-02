import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AccessibilityInfo, BackHandler, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CartProvider, useCart, type CartAddResult } from './src/cart/CartContext';
import { CatalogProvider, useCatalog } from './src/catalog/CatalogContext';
import BottomTabBar from './src/components/BottomTabBar';
import MorphToast from './src/components/MorphToast';
import { PressableProvider } from './src/components/pressable';
import { getProductById } from './src/data/catalog';
import {
  activeScreen,
  activeScreenKey,
  getReturnPath,
  goBack,
  openCart,
  pushScreen,
  removeUnavailableScreens,
  selectTab,
  startNavigation,
  updateFromScreen,
  viewTryOnProduct,
  type AppTab,
  type TryOnSource,
} from './src/navigation';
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
import { resolveInitialTryOnMode } from './src/tryOnMode';
import { usePhotoRecovery } from './src/tryOn/usePhotoRecovery';
import { useTryOnSettings } from './src/tryOn/useTryOnSettings';
import type { Product } from './src/types/catalog';

type ToastState = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  announceMessage?: boolean;
};

function IrisFitShell() {
  const reducedMotion = useAppReducedMotion();
  const { catalog, productsById, hydrated: catalogHydrated } = useCatalog();
  const { summary, addItem } = useCart();
  const [navigation, setNavigation] = useState(startNavigation);
  const { lastMode, setLastMode, livePreferences, updateRenderMode, updateDelegate } = useTryOnSettings();
  const markUserAction = usePhotoRecovery(setNavigation);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const screen = activeScreen(navigation);
  const screenKey = activeScreenKey(navigation);
  const top = navigation.stack.at(-1);
  const cartScreenKey = top?.screen === 'cart' ? top.key : 'cart';
  const shownTab = screen === 'shop' || screen === 'cart' ? screen : null;
  const shownTabRef = useRef(shownTab);
  shownTabRef.current = shownTab;
  const hasUnavailableScreen = catalogHydrated && catalog !== null && navigation.stack.some(
    (entry) => 'productId' in entry && !getProductById(productsById, entry.productId),
  );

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
    if (!hasUnavailableScreen) return;
    setNavigation((current) => removeUnavailableScreens(
      current, (id) => !!getProductById(productsById, id),
    ));
    if (top && 'productId' in top && !getProductById(productsById, top.productId)) {
      showToast({ message: '该商品已从云端下架，已返回上一页。' });
    }
  }, [hasUnavailableScreen, productsById, top, showToast]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'shop' || screen === 'tryon') return false;
      clearToast();
      setNavigation((current) => updateFromScreen(current, screenKey, goBack));
      return true;
    });
    return () => subscription.remove();
  }, [screen, screenKey, clearToast]);

  function openProductDetail(origin: number | AppTab, productId: string) {
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'detail', productId,
    })));
  }

  function enterTryOn(origin: number | AppTab, selectedProduct: Product, source: TryOnSource) {
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'tryon', productId: selectedProduct.id, source,
    })));
  }

  function openTab(tab: AppTab) {
    markUserAction();
    clearToast();
    setNavigation((current) => selectTab(current, tab));
  }

  function returnToPreviousScreen(origin: number) {
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, goBack));
  }

  function showCart(origin: number | AppTab) {
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, openCart));
  }

  function showTryOnProduct(origin: number, productId: string) {
    clearToast();
    setNavigation((current) => updateFromScreen(
      current, origin, (previous) => viewTryOnProduct(previous, productId),
    ));
  }

  function handleAddToCart(selectedProduct: Product): CartAddResult {
    const result = addItem(selectedProduct.id);
    if (result !== 'added') {
      if (result === 'unavailable') showToast({ message: '该商品暂不可加购。' });
      return result;
    }
    const message = `已加入购物车：${selectedProduct.name}`;
    showToast({
      message,
      actionLabel: '去购物车',
      onAction: () => showCart(screenKey),
      announceMessage: false,
    });
    AccessibilityInfo.announceForAccessibility(message);
    return result;
  }

  const tryOnProduct = top?.screen === 'tryon'
    ? getProductById(productsById, top.productId)
    : undefined;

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
      <View style={styles.container}>
        <ScreenLayer active={shownTab === 'shop'} tab>
          <ShopHomeScreen
            onSelectProduct={(selectedProduct) => openProductDetail('shop', selectedProduct.id)}
            onNotify={(message) => {
              if (shownTabRef.current === 'shop') showToast({ message });
            }}
          />
        </ScreenLayer>
        <ScreenLayer active={shownTab === 'cart'} tab>
          <CartScreen
            onOpenProductDetail={(productId) => openProductDetail(cartScreenKey, productId)}
            onTryOn={(selectedProduct) => enterTryOn(cartScreenKey, selectedProduct, 'cart')}
            onBrowseShop={() => openTab('shop')}
          />
        </ScreenLayer>
        {navigation.stack.map((entry, index) => {
          if (entry.screen !== 'detail') return null;
          const detailProduct = getProductById(productsById, entry.productId);
          if (!detailProduct) return null;
          const previous = navigation.stack[index - 1]?.screen ?? navigation.tab;

          return (
            <ScreenLayer
              key={entry.key}
              active={entry === top}
              entering={getDetailEnterAnimation(reducedMotion)}
            >
              <ProductDetailScreen
                product={detailProduct}
                cartCount={summary.totalQuantity}
                backLabel={previous === 'cart' ? '返回购物车' : '返回商城'}
                onBack={() => returnToPreviousScreen(entry.key)}
                onTryOn={(selectedProduct) => enterTryOn(entry.key, selectedProduct, 'detail')}
                onAddToCart={handleAddToCart}
                onOpenCart={() => showCart(entry.key)}
              />
            </ScreenLayer>
          );
        })}
        {top?.screen === 'tryon' && tryOnProduct && (
          <ScreenLayer key={top.key} active entering={getTabEnterAnimation(reducedMotion)}>
            <TryOnScreen
              product={tryOnProduct}
              source={top.source}
              returnPath={getReturnPath(navigation)}
              initialMode={resolveInitialTryOnMode(lastMode, !!(top.recoveredPhoto || top.recoveryNotice))}
              onModeChange={setLastMode}
              liveRenderMode={livePreferences.renderMode}
              onLiveRenderModeChange={updateRenderMode}
              liveDelegate={livePreferences.delegatePreference}
              onLiveDelegateChange={updateDelegate}
              recoveredPhoto={top.recoveredPhoto}
              recoveryNotice={top.recoveryNotice}
              onBack={() => returnToPreviousScreen(top.key)}
              onCameraOpenChange={setCameraOpen}
              onOpenProductDetail={(productId) => showTryOnProduct(top.key, productId)}
              onAddToCart={handleAddToCart}
            />
          </ScreenLayer>
        )}

        <MorphToast
          visible={toast !== null}
          message={toast?.message ?? ''}
          actionLabel={toast?.actionLabel}
          onAction={toast?.onAction}
          onDismiss={clearToast}
          suppressed={cameraOpen}
          announceMessage={toast?.announceMessage}
        />

        {shownTab && (
          <BottomTabBar
            activeTab={shownTab}
            cartCount={summary.totalQuantity}
            onSelectTab={openTab}
          />
        )}
        <StatusBar style="dark" />
      </View>
    </PressableProvider>
  );
}

type ScreenLayerProps = {
  active: boolean;
  tab?: boolean;
  entering?: ComponentProps<typeof Animated.View>['entering'];
  children: ReactNode;
};

function ScreenLayer({ active, tab, entering, children }: ScreenLayerProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.layer, {
        paddingTop: insets.top,
        paddingRight: insets.right,
        paddingBottom: tab ? 0 : insets.bottom,
        paddingLeft: insets.left,
      }, !active && styles.inactiveLayer]}
      pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!active}
    >
      <Animated.View style={styles.screenStage} entering={entering}>
        {children}
      </Animated.View>
    </View>
  );
}

function ShopWithCart() {
  const { productsById, hydrated } = useCatalog();
  return (
    <CartProvider productsById={productsById} catalogHydrated={hydrated}>
      <IrisFitShell />
    </CartProvider>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <CatalogProvider>
          <ShopWithCart />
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
  layer: {
    ...StyleSheet.absoluteFill,
  },
  inactiveLayer: {
    opacity: 0,
  },
  screenStage: {
    flex: 1,
  },
});

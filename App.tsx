import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { BackHandler, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { CartProvider, useCart } from './src/cart/CartContext';
import BottomTabBar, { type AppTab } from './src/components/BottomTabBar';
import MorphToast from './src/components/MorphToast';
import { PressableProvider } from './src/components/pressable';
import { PRODUCTS, getProductById } from './src/data/catalog';
import CartScreen from './src/screens/CartScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import ShopHomeScreen from './src/screens/ShopHomeScreen';
import TryOnScreen, { type RecoveredTryOnPhoto } from './src/screens/TryOnScreen';
import {
  getDetailEnterAnimation,
  getTabEnterAnimation,
  useAppReducedMotion,
} from './src/theme/motion';
import { COLORS, SPRINGS } from './src/theme/tokens';
import { discardCachedPhoto } from './src/tryOnInput';
import { clearPendingTryOnContext, consumePendingTryOnContext } from './src/tryOnRecovery';
import type { LensId, Product } from './src/types/catalog';

type TryOnTarget = {
  productId: string;
  lensId: LensId;
  returnToDetailId: string | null;
};

function IrisFitShell() {
  const reducedMotion = useAppReducedMotion();
  const { summary, addItem } = useCart();
  const [activeTab, setActiveTab] = useState<AppTab>('shop');
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [tryOnTarget, setTryOnTarget] = useState<TryOnTarget>({
    productId: PRODUCTS[0].id,
    lensId: PRODUCTS[0].lensId,
    returnToDetailId: null,
  });
  const [recoveredPhoto, setRecoveredPhoto] = useState<RecoveredTryOnPhoto | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  const userStartedActionRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const detailProduct = detailProductId ? getProductById(detailProductId) ?? null : null;

  const clearCartNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setCartNotice(null);
  }, []);

  const clearTryOnReturnTarget = useCallback(() => {
    setTryOnTarget((prev) =>
      prev.returnToDetailId ? { ...prev, returnToDetailId: null } : prev,
    );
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

    void ImagePicker.getPendingResultAsync()
      .then(async (pending) => {
        if (!pending) {
          clearPendingTryOnContext();
          return;
        }
        if ('canceled' in pending) {
          if (pending.canceled) {
            clearPendingTryOnContext();
            return;
          }
          const uri = pending.assets[0].uri;
          if (!active || userStartedActionRef.current) {
            discardCachedPhoto(uri);
            clearPendingTryOnContext();
            return;
          }
          const context = await consumePendingTryOnContext();
          if (!active || userStartedActionRef.current) {
            discardCachedPhoto(uri);
            return;
          }
          setDetailProductId(null);
          setTryOnTarget({
            productId: context.productId,
            lensId: context.lensId,
            returnToDetailId: null,
          });
          setActiveTab('tryon');
          setRecoveredPhoto({
            uri,
            productId: context.productId,
            lensId: context.lensId,
            token: Date.now(),
          });
        } else {
          clearPendingTryOnContext();
          if (active && !userStartedActionRef.current) {
            setDetailProductId(null);
            setActiveTab('tryon');
            setRecoveryNotice('无法恢复相册照片，请重新选图。');
          }
        }
      })
      .catch(() => {
        clearPendingTryOnContext();
        if (active && !userStartedActionRef.current) {
          setDetailProductId(null);
          setActiveTab('tryon');
          setRecoveryNotice('无法恢复相册照片，请重新选图。');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeTab === 'tryon' && tryOnTarget.returnToDetailId) {
        clearCartNotice();
        clearTryOnReturnTarget();
        setDetailProductId(tryOnTarget.returnToDetailId);
        setActiveTab('shop');
        return true;
      }
      if (activeTab === 'shop' && detailProduct) {
        clearCartNotice();
        setDetailProductId(null);
        return true;
      }
      if (activeTab !== 'shop') {
        clearCartNotice();
        clearTryOnReturnTarget();
        setActiveTab('shop');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [activeTab, detailProduct, tryOnTarget.returnToDetailId, clearCartNotice, clearTryOnReturnTarget]);

  const consumeRecoveredPhoto = useCallback(() => {
    setRecoveredPhoto(null);
  }, []);

  const consumeRecoveryNotice = useCallback(() => {
    setRecoveryNotice(null);
  }, []);

  function openProductDetail(productId: string) {
    userStartedActionRef.current = true;
    clearCartNotice();
    clearTryOnReturnTarget();
    setActiveTab('shop');
    setDetailProductId(productId);
  }

  function enterTryOn(product: Product, returnToDetailId: string | null) {
    userStartedActionRef.current = true;
    clearCartNotice();
    setDetailProductId(null);
    setTryOnTarget({
      productId: product.id,
      lensId: product.lensId,
      returnToDetailId,
    });
    setActiveTab('tryon');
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

  function openCartTab() {
    userStartedActionRef.current = true;
    clearCartNotice();
    clearTryOnReturnTarget();
    setDetailProductId(null);
    setActiveTab('cart');
  }

  const hideBottomBar = (activeTab === 'shop' && detailProduct !== null) || cameraOpen;
  const routeKey = detailProduct ? `detail-${detailProduct.id}` : `tab-${activeTab}`;
  const routeEntering = detailProduct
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
        edges={hideBottomBar ? undefined : ['top', 'left', 'right']}
      >
        <View style={styles.body}>
          <Animated.View key={routeKey} entering={routeEntering} style={styles.screenStage}>
            {activeTab === 'shop' && detailProduct ? (
              <ProductDetailScreen
                product={detailProduct}
                cartCount={summary.totalQuantity}
                onBack={() => {
                  clearCartNotice();
                  setDetailProductId(null);
                }}
                onTryOn={(product) => enterTryOn(product, product.id)}
                onAddToCart={handleAddToCart}
                onOpenCart={openCartTab}
              />
            ) : activeTab === 'shop' ? (
              <ShopHomeScreen
                onSelectProduct={(product) => openProductDetail(product.id)}
                onTryOnProduct={(product) => enterTryOn(product, null)}
              />
            ) : activeTab === 'tryon' ? (
              <TryOnScreen
                initialProductId={tryOnTarget.productId}
                initialLensId={tryOnTarget.lensId}
                recoveredPhoto={recoveredPhoto}
                recoveryNotice={recoveryNotice}
                onConsumeRecoveredPhoto={consumeRecoveredPhoto}
                onConsumeRecoveryNotice={consumeRecoveryNotice}
                onBack={
                  tryOnTarget.returnToDetailId
                    ? () => {
                        const targetId = tryOnTarget.returnToDetailId;
                        clearCartNotice();
                        clearTryOnReturnTarget();
                        setDetailProductId(targetId);
                        setActiveTab('shop');
                      }
                    : undefined
                }
                onCameraOpenChange={setCameraOpen}
                onOpenProductDetail={openProductDetail}
                onAddToCart={handleAddToCart}
              />
            ) : (
              <CartScreen
                onOpenProductDetail={openProductDetail}
                onBrowseShop={() => {
                  userStartedActionRef.current = true;
                  clearCartNotice();
                  clearTryOnReturnTarget();
                  setDetailProductId(null);
                  setActiveTab('shop');
                }}
              />
            )}
          </Animated.View>
        </View>

        <MorphToast
          visible={cartNotice !== null}
          message={cartNotice}
          actionLabel="去购物车"
          onAction={openCartTab}
          onDismiss={clearCartNotice}
          suppressed={cameraOpen}
        />

        {!hideBottomBar && (
          <BottomTabBar
            activeTab={activeTab}
            cartCount={summary.totalQuantity}
            onSelectTab={(tab) => {
              userStartedActionRef.current = true;
              clearCartNotice();
              if (tab !== 'tryon') {
                clearTryOnReturnTarget();
              }
              if (tab === 'shop') {
                setDetailProductId(null);
              }
              setActiveTab(tab);
            }}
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

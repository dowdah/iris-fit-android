import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import BottomTabBar, { type AppTab } from './src/components/BottomTabBar';
import { PRODUCTS, getProductById } from './src/data/catalog';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import ShopHomeScreen from './src/screens/ShopHomeScreen';
import TryOnScreen, { type RecoveredTryOnPhoto } from './src/screens/TryOnScreen';
import { discardCachedPhoto } from './src/tryOnInput';
import { clearPendingTryOnContext, consumePendingTryOnContext } from './src/tryOnRecovery';
import type { LensId, Product } from './src/types/catalog';

type TryOnTarget = {
  productId: string;
  lensId: LensId;
  returnToDetailId: string | null;
};

export default function App() {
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

  const detailProduct = detailProductId ? getProductById(detailProductId) ?? null : null;

  useEffect(() => {
    let active = true;

    void ImagePicker.getPendingResultAsync()
      .then(async (pending) => {
        if (!pending) return;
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
        setCartNotice(null);
        setDetailProductId(tryOnTarget.returnToDetailId);
        setActiveTab('shop');
        return true;
      }
      if (activeTab === 'shop' && detailProduct) {
        setCartNotice(null);
        setDetailProductId(null);
        return true;
      }
      if (activeTab !== 'shop') {
        setCartNotice(null);
        setActiveTab('shop');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [activeTab, detailProduct, tryOnTarget.returnToDetailId]);

  const consumeRecoveredPhoto = useCallback(() => {
    setRecoveredPhoto(null);
  }, []);

  const consumeRecoveryNotice = useCallback(() => {
    setRecoveryNotice(null);
  }, []);

  function openProductDetail(productId: string) {
    userStartedActionRef.current = true;
    setCartNotice(null);
    setActiveTab('shop');
    setDetailProductId(productId);
  }

  function enterTryOn(product: Product, returnToDetailId: string | null) {
    userStartedActionRef.current = true;
    setCartNotice(null);
    setDetailProductId(null);
    setTryOnTarget({
      productId: product.id,
      lensId: product.lensId,
      returnToDetailId,
    });
    setActiveTab('tryon');
  }

  function handlePlaceholderAddToCart(product: Product) {
    setCartNotice(`购物车模块接入中：已选择 ${product.name}`);
  }

  const hideBottomBar = (activeTab === 'shop' && detailProduct !== null) || cameraOpen;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <View style={styles.body}>
            {activeTab === 'shop' && detailProduct ? (
              <ProductDetailScreen
                product={detailProduct}
                onBack={() => {
                  setCartNotice(null);
                  setDetailProductId(null);
                }}
                onTryOn={(product) => enterTryOn(product, product.id)}
                onAddToCart={handlePlaceholderAddToCart}
                cartFeedback={cartNotice}
                onOpenCart={() => {
                  userStartedActionRef.current = true;
                  setCartNotice(null);
                  setDetailProductId(null);
                  setActiveTab('cart');
                }}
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
                        setCartNotice(null);
                        setDetailProductId(targetId);
                        setActiveTab('shop');
                      }
                    : undefined
                }
                onCameraOpenChange={setCameraOpen}
                onOpenProductDetail={openProductDetail}
                onAddToCart={handlePlaceholderAddToCart}
                cartFeedback={cartNotice}
                onOpenCart={() => {
                  userStartedActionRef.current = true;
                  setCartNotice(null);
                  setActiveTab('cart');
                }}
              />
            ) : (
              <View style={styles.placeholder}>
                <Text style={styles.placeholderTitle}>本地购物车实现中</Text>
                <Text style={styles.placeholderText}>将在下一批次接入持久化购物车。</Text>
              </View>
            )}
          </View>

          {!hideBottomBar && (
            <BottomTabBar
              activeTab={activeTab}
              cartCount={0}
              onSelectTab={(tab) => {
                userStartedActionRef.current = true;
                setCartNotice(null);
                setActiveTab(tab);
              }}
            />
          )}
          <StatusBar style="dark" />
        </SafeAreaView>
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
    backgroundColor: '#ffffff',
  },
  body: {
    flex: 1,
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
    backgroundColor: '#f6f8f9',
  },
  placeholderTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#162125',
  },
  placeholderText: {
    fontSize: 14,
    color: '#5a6b72',
    textAlign: 'center',
  },
});

import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import BottomTabBar, { type AppTab } from './src/components/BottomTabBar';
import { PRODUCTS, getProductById } from './src/data/catalog';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import ShopHomeScreen from './src/screens/ShopHomeScreen';
import type { Product } from './src/types/catalog';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('shop');
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [selectedTryOnProduct, setSelectedTryOnProduct] = useState<Product>(PRODUCTS[0]);
  const [notice, setNotice] = useState<string | null>(null);

  const detailProduct = detailProductId ? getProductById(detailProductId) ?? null : null;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeTab === 'shop' && detailProduct) {
        setDetailProductId(null);
        setNotice(null);
        return true;
      }
      if (activeTab !== 'shop') {
        setActiveTab('shop');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [activeTab, detailProduct]);

  function openProductDetail(product: Product) {
    setNotice(null);
    setActiveTab('shop');
    setDetailProductId(product.id);
  }

  function enterTryOn(product: Product) {
    setNotice(null);
    setSelectedTryOnProduct(product);
    setDetailProductId(null);
    setActiveTab('tryon');
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <View style={styles.body}>
            {activeTab === 'shop' && detailProduct ? (
              <ProductDetailScreen
                product={detailProduct}
                onBack={() => {
                  setDetailProductId(null);
                  setNotice(null);
                }}
                onTryOn={enterTryOn}
                onAddToCart={(product) => {
                  setNotice(`购物车模块接入中：已选择 ${product.name}`);
                }}
                cartFeedback={notice}
                onOpenCart={() => {
                  setDetailProductId(null);
                  setActiveTab('cart');
                }}
              />
            ) : activeTab === 'shop' ? (
              <ShopHomeScreen
                onSelectProduct={openProductDetail}
                onTryOnProduct={enterTryOn}
              />
            ) : activeTab === 'tryon' ? (
              <View style={styles.placeholder}>
                <Text style={styles.placeholderTitle}>照片试戴接入中</Text>
                <Text style={styles.placeholderText}>
                  当前传入款式：{selectedTryOnProduct.name}（lensId={selectedTryOnProduct.lensId}）
                </Text>
              </View>
            ) : (
              <View style={styles.placeholder}>
                <Text style={styles.placeholderTitle}>本地购物车实现中</Text>
                <Text style={styles.placeholderText}>将在本阶段下一批次接入持久化购物车。</Text>
              </View>
            )}
          </View>

          {!(activeTab === 'shop' && detailProduct) && (
            <BottomTabBar
              activeTab={activeTab}
              cartCount={0}
              onSelectTab={(tab) => {
                setNotice(null);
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

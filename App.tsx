import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useFonts } from 'expo-font';
import * as Haptics from 'expo-haptics';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AccessibilityInfo, ActivityIndicator, Alert, BackHandler, Keyboard, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountProvider, useAccount } from './src/account/AccountContext';
import { useActivityHistory } from './src/activity/useActivityHistory';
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
  selectCheckoutAddress,
  selectTab,
  startNavigation,
  updateFromScreen,
  viewTryOnProduct,
  type AccountScreenRoute,
  type AppTab,
  type TryOnSource,
} from './src/navigation';
import { createCheckoutQuote, type CheckoutQuote } from './src/orders/orderLogic';
import AccountInformationScreen from './src/screens/AccountInformationScreen';
import AccountScreen from './src/screens/AccountScreen';
import ActivityHistoryScreen from './src/screens/ActivityHistoryScreen';
import AddressBookScreen from './src/screens/AddressBookScreen';
import AuthScreen from './src/screens/AuthScreen';
import CartScreen from './src/screens/CartScreen';
import CheckoutScreen from './src/screens/CheckoutScreen';
import FavoritesScreen from './src/screens/FavoritesScreen';
import OrderDetailScreen from './src/screens/OrderDetailScreen';
import OrderHistoryScreen from './src/screens/OrderHistoryScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import ShopHomeScreen from './src/screens/ShopHomeScreen';
import TryOnScreen from './src/screens/TryOnScreen';
import {
  getPushEnterAnimation,
  useAppReducedMotion,
} from './src/theme/motion';
import { COLORS, SPRINGS } from './src/theme/tokens';
import { resolveInitialTryOnMode } from './src/tryOnMode';
import { getComparisonProductIds } from './src/tryOn/photoComparison';
import { usePhotoRecovery } from './src/tryOn/usePhotoRecovery';
import { useTryOnSettings } from './src/tryOn/useTryOnSettings';
import type { Product } from './src/types/catalog';

void SplashScreen.preventAutoHideAsync().catch(() => {});

type ToastState = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  announceMessage?: boolean;
};

function IrisFitShell({
  initialTab, markUserAction, registerTarget,
}: { initialTab: AppTab } & ReturnType<typeof usePhotoRecovery>) {
  const reducedMotion = useAppReducedMotion();
  const { catalog, productsById, hydrated: catalogHydrated } = useCatalog();
  const {
    user, status: accountStatus, configured, busy: accountBusy, restorePending, retrySession,
    signIn, register, signOut,
  } = useAccount();
  const activity = useActivityHistory(user?.id);
  const { recordBrowse, recordTryOn } = activity;
  const {
    summary, hydrated, addItem, profileName, orders, commerceStatus, commerceSaving, isCommerceSaving,
    retryCommerceStorage, saveProfileName, addresses, defaultAddressId, saveAddress, removeAddress,
    setDefaultAddress, submitSimulatedOrder, cancelSimulatedOrder, reorderSimulatedOrder,
    favoriteProductIds, toggleFavorite,
  } = useCart();
  const [navigation, setNavigation] = useState(() => startNavigation(initialTab));
  const accountId = user?.id ?? null;
  const identityPending = accountStatus === 'loading' || restorePending;
  useLayoutEffect(() => {
    if (!identityPending) return registerTarget({ accountId, restore: setNavigation });
  }, [accountId, identityPending, registerTarget]);
  const { lastMode, setLastMode, livePreferences, updateRenderMode, updateDelegate } = useTryOnSettings();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const checkoutBusyRef = useRef(false);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const screen = activeScreen(navigation);
  const screenKey = activeScreenKey(navigation);
  const top = navigation.stack.at(-1);
  const openDetailId = top?.screen === 'detail' ? top.productId : undefined;
  const browsingProductId = openDetailId && getProductById(productsById, openDetailId) ? openDetailId : undefined;
  const cartScreenKey = top?.screen === 'cart' ? top.key : 'cart';
  const shownTab = screen === 'shop' || screen === 'cart' || screen === 'account' ? screen : null;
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
    if (browsingProductId) recordBrowse(browsingProductId);
  }, [browsingProductId, recordBrowse]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'shop' || screen === 'tryon') return false;
      if (checkoutBusyRef.current || isCommerceSaving() || accountBusy || activity.clearing) return true;
      clearToast();
      setNavigation((current) => updateFromScreen(current, screenKey, goBack));
      return true;
    });
    return () => subscription.remove();
  }, [screen, screenKey, clearToast, isCommerceSaving, accountBusy, activity.clearing]);

  function openProductDetail(origin: number | AppTab, productId: string) {
    if (isCommerceSaving()) return;
    Keyboard.dismiss();
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'detail', productId,
    })));
  }

  function enterTryOn(
    origin: number | AppTab,
    selectedProduct: Product,
    source: TryOnSource,
    comparisonProductIds?: readonly string[],
  ) {
    if (isCommerceSaving()) return;
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'tryon', productId: selectedProduct.id, source, comparisonProductIds,
    })));
  }

  function openTab(tab: AppTab) {
    if (isCommerceSaving() || accountBusy) return;
    Keyboard.dismiss();
    if (tab !== 'account' || !restorePending) markUserAction();
    clearToast();
    setNavigation((current) => selectTab(current, tab));
  }

  function returnToPreviousScreen(origin: number) {
    if (checkoutBusyRef.current || isCommerceSaving() || accountBusy || activity.clearing) return;
    Keyboard.dismiss();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, goBack));
  }

  function showCart(origin: number | AppTab) {
    if (isCommerceSaving()) return;
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, openCart));
  }

  function showTryOnProduct(origin: number, productId: string) {
    if (isCommerceSaving()) return;
    clearToast();
    setNavigation((current) => updateFromScreen(
      current, origin, (previous) => viewTryOnProduct(previous, productId),
    ));
  }

  function openCheckout() {
    if (!hydrated || !catalog || isCommerceSaving() || summary.lines.length === 0) return;
    markUserAction();
    clearToast();
    setCheckoutNotice(null);
    setNavigation((current) => updateFromScreen(current, cartScreenKey, (previous) => pushScreen(previous, {
      screen: 'checkout',
      quote: createCheckoutQuote(summary),
      excludedCount: summary.unavailableItems.length,
      addressId: defaultAddressId,
    })));
  }

  function openAuth() {
    if (isCommerceSaving() || accountBusy) return;
    Keyboard.dismiss();
    if (!restorePending) markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, 'account', (previous) => pushScreen(previous, { screen: 'auth' })));
  }

  function confirmSignOut() {
    if (isCommerceSaving() || accountBusy) return;
    const label = restorePending && !user ? '清除上次登录' : '退出登录';
    Alert.alert(label, '将清除这台设备保存的登录信息。账号的购物资料和活动记录仍保存在本机。', [
      { text: '取消', style: 'cancel' },
      {
        text: label,
        style: 'destructive',
        onPress: () => {
          void signOut().then((signedOut) => {
            if (!signedOut) showToast({ message: '暂时无法清除本机登录状态，请重试。' });
          });
        },
      },
    ]);
  }

  function openAddresses(origin: number | 'account') {
    if (checkoutBusyRef.current || isCommerceSaving()) return;
    Keyboard.dismiss();
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'addresses', mode: origin === 'account' ? 'manage' : 'checkout',
    })));
  }

  function chooseCheckoutAddress(origin: number, addressId: string) {
    Keyboard.dismiss();
    setCheckoutNotice(null);
    setNavigation((current) => updateFromScreen(current, origin, (previous) => selectCheckoutAddress(previous, addressId)));
  }

  function openOrders(origin: number | 'account') {
    if (isCommerceSaving() || accountBusy) return;
    Keyboard.dismiss();
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, { screen: 'orders' })));
  }

  function openAccountPage(route: AccountScreenRoute) {
    if (isCommerceSaving() || accountBusy) return;
    Keyboard.dismiss();
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, 'account', (previous) => pushScreen(previous, route)));
  }

  function compareFavorites(origin: number, productIds: readonly string[]) {
    const first = productIds.map((id) => getProductById(productsById, id)).find((product) => product !== undefined);
    if (!first) return;
    const comparison = getComparisonProductIds(first.id, productIds, (id) => !!getProductById(productsById, id));
    if (comparison.length >= 2) enterTryOn(origin, first, 'favorites', comparison);
  }

  async function changeFavorite(productId: string) {
    if (commerceStatus !== 'ready' || isCommerceSaving() || accountBusy) return;
    const wasFavorite = favoriteProductIds.includes(productId);
    const saved = await toggleFavorite(productId);
    showToast({
      message: saved ? (wasFavorite ? '已移除收藏。' : '已加入收藏。') : '收藏更新未保存，请重试。',
    });
  }

  function openOrder(origin: number | 'account', orderId: string) {
    if (isCommerceSaving() || accountBusy) return;
    markUserAction();
    clearToast();
    setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(previous, {
      screen: 'order', orderId, isNewOrder: false,
    })));
  }

  async function confirmCheckout(origin: number, quote: CheckoutQuote, addressId: string) {
    if (checkoutBusyRef.current) return;
    checkoutBusyRef.current = true;
    setCheckoutBusy(true);
    setCheckoutNotice(null);
    try {
      const result = await submitSimulatedOrder(quote, addressId);
      switch (result.status) {
        case 'placed':
          setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(goBack(previous), {
            screen: 'order', orderId: result.order.id, isNewOrder: true,
          })));
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          AccessibilityInfo.announceForAccessibility('模拟下单成功');
          break;
        case 'changed':
          setNavigation((current) => updateFromScreen(current, origin, (previous) => pushScreen(goBack(previous), {
            screen: 'checkout', quote: result.quote, excludedCount: result.excludedCount, addressId,
          })));
          setCheckoutNotice('商品或金额有变动，请重新核对后确认。');
          break;
        case 'empty':
          setNavigation((current) => updateFromScreen(current, origin, goBack));
          showToast({ message: '购物车里没有可结算的商品。' });
          break;
        case 'unavailable':
          setCheckoutNotice('暂时无法核对购物车，请返回后重试。');
          break;
        case 'address-required':
          setCheckoutNotice('请选择可用的收货地址，再确认模拟下单。');
          break;
        case 'busy':
          setCheckoutNotice('本机资料正在保存，请稍后再确认。');
          break;
        case 'save-failed':
          setCheckoutNotice('订单保存失败，购物车已保留。请重试。');
          break;
      }
    } catch {
      setCheckoutNotice('订单保存失败，购物车已保留。请重试。');
    } finally {
      checkoutBusyRef.current = false;
      setCheckoutBusy(false);
    }
  }

  async function cancelOrder(orderId: string) {
    if (isCommerceSaving()) return;
    const saved = await cancelSimulatedOrder(orderId);
    showToast({ message: saved ? '已取消模拟订单。' : '取消未保存，请重试。' });
  }

  async function reorderOrder(origin: number, orderId: string) {
    if (isCommerceSaving()) return;
    const result = await reorderSimulatedOrder(orderId);
    switch (result.status) {
      case 'added':
        showToast({
          message: result.skippedQuantity > 0
            ? `已加入 ${result.addedQuantity} 件，${result.skippedQuantity} 件因下架或达上限未加入。`
            : `已按当前价格加入 ${result.addedQuantity} 件。`,
          actionLabel: '去购物车',
          onAction: () => showCart(origin),
        });
        break;
      case 'empty':
        showToast({ message: '原订单商品已下架或达到购物车上限。' });
        break;
      case 'unavailable':
        showToast({ message: '商品目录暂未就绪，请稍后重试。' });
        break;
      case 'busy':
        showToast({ message: '购物车正在保存，请稍后重试。' });
        break;
      case 'save-failed':
        showToast({ message: '购物车保存失败，请重试。' });
        break;
    }
  }

  function handleAddToCart(selectedProduct: Product, variantId?: string): CartAddResult {
    const result = addItem(selectedProduct.id, variantId);
    if (result !== 'added') {
      if (result === 'unavailable') showToast({ message: '该商品或规格暂不可加购。' });
      if (result === 'loading') showToast({ message: '本机购物车暂未就绪，请稍后重试。' });
      return result;
    }
    const variantLabel = selectedProduct.variants?.find((variant) => variant.id === variantId)?.label;
    const message = `已加入购物车：${selectedProduct.name}${variantLabel ? ` · ${variantLabel}` : ''}`;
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
  const orderHistory = navigation.stack.find((entry) => entry.screen === 'orders');
  const favorites = navigation.stack.find((entry) => entry.screen === 'favorites');
  const activityHistory = navigation.stack.find((entry) => entry.screen === 'history');
  const latestOrder = orders[0];
  const favoriteSaving = commerceStatus !== 'ready' || commerceSaving || accountBusy;
  const visibleOrder = top?.screen === 'order' ? orders.find((order) => order.id === top.orderId) : undefined;
  const checkout = navigation.stack.find((entry) => entry.screen === 'checkout');
  const selectedAddress = addresses.find((address) => address.id === checkout?.addressId) ?? null;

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
      <View style={[styles.container, shownTab === 'account' && styles.accountCanvas]}>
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
            onCheckout={openCheckout}
          />
        </ScreenLayer>
        <ScreenLayer active={shownTab === 'account'} tab>
          <AccountScreen
            active={shownTab === 'account'}
            user={user}
            accountStatus={accountStatus}
            accountBusy={accountBusy}
            restorePending={restorePending}
            onRetrySession={() => void retrySession()}
            onOpenAuth={openAuth}
            onSignOut={confirmSignOut}
            profileName={profileName}
            addressCount={addresses.length}
            orderCount={orders.length}
            favoriteCount={favoriteProductIds.length}
            triedCount={activity.tried.length}
            browsedCount={activity.browsed.length}
            activityReady={activity.status === 'ready'}
            latestOrder={latestOrder}
            storageStatus={commerceStatus}
            onRetry={retryCommerceStorage}
            onSaveProfileName={saveProfileName}
            onOpenAddresses={() => openAddresses('account')}
            onOpenOrders={() => openOrders('account')}
            onOpenFavorites={() => openAccountPage({ screen: 'favorites' })}
            onOpenTryOnHistory={() => openAccountPage({ screen: 'history', kind: 'tried' })}
            onOpenBrowseHistory={() => openAccountPage({ screen: 'history', kind: 'browsed' })}
            onOpenPrivacy={() => openAccountPage({ screen: 'accountInfo', kind: 'privacy' })}
            onOpenAbout={() => openAccountPage({ screen: 'accountInfo', kind: 'about' })}
            onBrowseShop={() => openTab('shop')}
            onOpenLatestOrder={() => { if (latestOrder) openOrder('account', latestOrder.id); }}
          />
        </ScreenLayer>
        {favorites && (
          <ScreenLayer key={favorites.key} active={favorites === top} entering={getPushEnterAnimation(reducedMotion)}>
            <FavoritesScreen
              productIds={favoriteProductIds}
              storageStatus={commerceStatus}
              busy={commerceSaving || accountBusy}
              onRetry={retryCommerceStorage}
              onBack={() => returnToPreviousScreen(favorites.key)}
              onBrowse={() => openTab('shop')}
              onOpenProduct={(productId) => openProductDetail(favorites.key, productId)}
              onTryOn={(selectedProduct) => enterTryOn(favorites.key, selectedProduct, 'favorites')}
              onCompare={(productIds) => compareFavorites(favorites.key, productIds)}
              onRemove={(productId) => void changeFavorite(productId)}
            />
          </ScreenLayer>
        )}
        {activityHistory && (
          <ScreenLayer key={activityHistory.key} active={activityHistory === top} entering={getPushEnterAnimation(reducedMotion)}>
            <ActivityHistoryScreen
              kind={activityHistory.kind}
              entries={activity[activityHistory.kind]}
              status={activity.status}
              onRetry={activity.retry}
              onBack={() => returnToPreviousScreen(activityHistory.key)}
              onBrowseShop={() => openTab('shop')}
              onOpenProduct={(id) => openProductDetail(activityHistory.key, id)}
              onTryOn={(product) => enterTryOn(activityHistory.key, product, 'history')}
            />
          </ScreenLayer>
        )}
        {top?.screen === 'accountInfo' && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <AccountInformationScreen
              kind={top.kind}
              status={activity.status}
              browsedCount={activity.browsed.length}
              triedCount={activity.tried.length}
              clearing={activity.clearing}
              onBack={() => returnToPreviousScreen(top.key)}
              onRetry={activity.retry}
              onClear={activity.clear}
            />
          </ScreenLayer>
        )}
        {navigation.stack.map((entry, index) => {
          if (entry.screen !== 'detail') return null;
          const detailProduct = getProductById(productsById, entry.productId);
          if (!detailProduct) return null;
          const previous = navigation.stack[index - 1]?.screen ?? navigation.tab;

          return (
            <ScreenLayer
              key={entry.key}
              active={entry === top}
              entering={getPushEnterAnimation(reducedMotion)}
            >
              <ProductDetailScreen
                product={detailProduct}
                cartCount={summary.totalQuantity}
                backLabel={previous === 'cart' ? '返回购物车'
                  : previous === 'favorites' ? '返回我的收藏'
                  : previous === 'history' ? '返回记录' : '返回商城'}
                favorite={favoriteProductIds.includes(detailProduct.id)}
                favoriteBusy={favoriteSaving}
                onToggleFavorite={() => void changeFavorite(detailProduct.id)}
                onBack={() => returnToPreviousScreen(entry.key)}
                onTryOn={(selectedProduct) => enterTryOn(entry.key, selectedProduct, 'detail')}
                onAddToCart={handleAddToCart}
                onOpenCart={() => showCart(entry.key)}
              />
            </ScreenLayer>
          );
        })}
        {top?.screen === 'tryon' && tryOnProduct && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <TryOnScreen
              product={tryOnProduct}
              accountId={user?.id ?? null}
              source={top.source}
              returnPath={getReturnPath(navigation)}
              initialMode={resolveInitialTryOnMode(
                lastMode, !!(top.recoveredPhoto || top.recoveryNotice || top.comparisonProductIds?.length),
              )}
              onModeChange={setLastMode}
              onTryOnSuccess={recordTryOn}
              liveRenderMode={livePreferences.renderMode}
              onLiveRenderModeChange={updateRenderMode}
              liveDelegate={livePreferences.delegatePreference}
              onLiveDelegateChange={updateDelegate}
              recoveredPhoto={top.recoveredPhoto}
              legacyRecoveredPhoto={top.legacyRecoveredPhoto}
              recoveryNotice={top.recoveryNotice}
              initialComparisonIds={top.comparisonProductIds}
              initialActiveProductId={top.activeProductId}
              favoriteProductIds={favoriteProductIds}
              favoriteSaving={favoriteSaving}
              onToggleFavorite={(selectedProduct) => void changeFavorite(selectedProduct.id)}
              onBack={() => returnToPreviousScreen(top.key)}
              onCameraOpenChange={setCameraOpen}
              onOpenProductDetail={(productId) => showTryOnProduct(top.key, productId)}
              onAddToCart={handleAddToCart}
            />
          </ScreenLayer>
        )}
        {top?.screen === 'auth' && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <AuthScreen
              configured={configured}
              busy={accountBusy}
              onBack={() => returnToPreviousScreen(top.key)}
              onSignIn={signIn}
              onRegister={register}
            />
          </ScreenLayer>
        )}
        {top?.screen === 'addresses' && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <AddressBookScreen
              addresses={addresses}
              defaultAddressId={defaultAddressId}
              selectedAddressId={selectedAddress?.id ?? null}
              mode={top.mode}
              onBack={() => returnToPreviousScreen(top.key)}
              onSaveAddress={saveAddress}
              onRemoveAddress={removeAddress}
              onSetDefaultAddress={setDefaultAddress}
              onSelectAddress={(id) => chooseCheckoutAddress(top.key, id)}
            />
          </ScreenLayer>
        )}
        {top?.screen === 'checkout' && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <CheckoutScreen
              quote={top.quote}
              excludedCount={top.excludedCount}
              profileName={profileName || user?.username || ''}
              address={selectedAddress}
              onOpenAddresses={() => openAddresses(top.key)}
              busy={checkoutBusy}
              notice={checkoutNotice}
              onBack={() => returnToPreviousScreen(top.key)}
              onConfirm={() => {
                if (selectedAddress) void confirmCheckout(top.key, top.quote, selectedAddress.id);
              }}
            />
          </ScreenLayer>
        )}
        {orderHistory && (
          <ScreenLayer key={orderHistory.key} active={orderHistory === top} entering={getPushEnterAnimation(reducedMotion)}>
            <OrderHistoryScreen
              orders={orders}
              storageStatus={commerceStatus}
              onRetry={retryCommerceStorage}
              onBack={() => returnToPreviousScreen(orderHistory.key)}
              onOpenOrder={(id) => openOrder(orderHistory.key, id)}
              onBrowseShop={() => openTab('shop')}
            />
          </ScreenLayer>
        )}
        {top?.screen === 'order' && visibleOrder && (
          <ScreenLayer key={top.key} active entering={getPushEnterAnimation(reducedMotion)}>
            <OrderDetailScreen
              order={visibleOrder}
              isNewOrder={top.isNewOrder}
              onBack={() => returnToPreviousScreen(top.key)}
              onBrowseShop={() => openTab('shop')}
              onOpenOrders={() => openOrders(top.key)}
              mutating={commerceSaving}
              onCancel={() => void cancelOrder(visibleOrder.id)}
              onReorder={() => void reorderOrder(top.key, visibleOrder.id)}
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
            disabled={commerceSaving || accountBusy}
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
  const reducedMotion = useAppReducedMotion();
  const tabOpacity = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    if (!tab) return;
    tabOpacity.value = reducedMotion
      ? (active ? 1 : 0)
      : withTiming(active ? 1 : 0, { duration: 160 });
  }, [active, reducedMotion, tab, tabOpacity]);

  const tabStyle = useAnimatedStyle(() => ({
    opacity: tab ? tabOpacity.value : 1,
  }));

  return (
    <View
      style={[styles.layer, {
        zIndex: active ? 1 : 0,
        paddingTop: insets.top,
        paddingRight: insets.right,
        paddingBottom: tab ? 0 : insets.bottom,
        paddingLeft: insets.left,
      }, !active && styles.inactiveLayer]}
      pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!active}
    >
      <Animated.View style={[styles.screenStage, tabStyle]} entering={entering}>
        {children}
      </Animated.View>
    </View>
  );
}

function ShopWithCart() {
  const { productsById, hydrated } = useCatalog();
  const { user, status } = useAccount();
  const photoRecovery = usePhotoRecovery();
  const scope = user?.id ?? 'guest';
  const previousScope = useRef<string | null>(null);
  const firstTab = previousScope.current !== null && previousScope.current !== scope ? 'account' : 'shop';

  useEffect(() => {
    if (status !== 'loading') previousScope.current = scope;
  }, [scope, status]);

  if (status === 'loading') {
    return (
      <View style={styles.opening}>
        <ActivityIndicator color={COLORS.goldInk} />
        <Text accessibilityLiveRegion="polite" style={styles.openingText}>正在打开美瞳馆…</Text>
      </View>
    );
  }

  return (
    <CartProvider
      key={scope}
      accountId={user?.id}
      accountName={user?.username}
      productsById={productsById}
      catalogHydrated={hydrated}
    >
      <IrisFitShell initialTab={firstTab} {...photoRecovery} />
    </CartProvider>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    ArchivoDisplay: require('./assets/fonts/ArchivoDisplay-ExtraBold.ttf'),
    ArchivoNumeric: require('./assets/fonts/ArchivoNumeric-SemiBold.ttf'),
  });

  useEffect(() => {
    if (!fontsLoaded && !fontError) return;
    if (fontError && __DEV__) console.warn('IrisFitFonts', fontError);
    void SplashScreen.hideAsync().catch(() => {});
  }, [fontError, fontsLoaded]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <CatalogProvider>
          <AccountProvider>
            <ShopWithCart />
          </AccountProvider>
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
    backgroundColor: COLORS.canvas,
  },
  accountCanvas: {
    backgroundColor: COLORS.canvas,
  },
  opening: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: COLORS.canvas,
  },
  openingText: {
    color: COLORS.inkMuted,
    fontSize: 15,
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

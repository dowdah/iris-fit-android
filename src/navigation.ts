import type { CheckoutQuote } from './orders/orderLogic';
import type { PhotoInput } from './tryOn/photoSession';

export type AppTab = 'shop' | 'cart' | 'account';

type AccountBrowseScreen = { screen: 'favorites' } | { screen: 'history'; kind: 'browsed' | 'tried' };
type AccountInformationRoute = { screen: 'accountInfo'; kind: 'privacy' | 'about' };
type BrowseScreen = { screen: 'detail'; productId: string } | { screen: 'cart' } | AccountBrowseScreen;
export type TryOnSource = BrowseScreen['screen'];
export type AccountScreenRoute = AccountBrowseScreen | AccountInformationRoute;

export type ReturnPath = { tab: AppTab; screens: readonly BrowseScreen[] };

type OrderScreen =
  | { screen: 'checkout'; quote: CheckoutQuote; excludedCount: number; addressId: string | null }
  | { screen: 'addresses'; mode: 'manage' | 'checkout' }
  | { screen: 'orders' }
  | { screen: 'order'; orderId: string; isNewOrder: boolean };

type TryOnScreen = {
  screen: 'tryon';
  productId: string;
  source: TryOnSource;
  comparisonProductIds?: readonly string[];
  activeProductId?: string;
  recoveredPhoto?: PhotoInput;
  legacyRecoveredPhoto?: boolean;
  recoveryNotice?: string;
};

type StackScreen = BrowseScreen | TryOnScreen | OrderScreen | AccountInformationRoute | { screen: 'auth' };
type Entry = StackScreen & { key: number };
export type Navigation = { tab: AppTab; stack: readonly Entry[]; nextKey: number };

export function startNavigation(tab: AppTab = 'shop'): Navigation {
  return { tab, stack: [], nextKey: 0 };
}

export function activeScreen(navigation: Navigation) {
  return navigation.stack.at(-1)?.screen ?? navigation.tab;
}

export function activeScreenKey(navigation: Navigation): number | AppTab {
  return navigation.stack.at(-1)?.key ?? navigation.tab;
}

export function updateFromScreen(
  navigation: Navigation,
  origin: number | AppTab,
  update: (current: Navigation) => Navigation,
): Navigation {
  return activeScreenKey(navigation) === origin ? update(navigation) : navigation;
}

export function pushScreen(navigation: Navigation, screen: StackScreen): Navigation {
  return {
    ...navigation,
    stack: [...navigation.stack, { ...screen, key: navigation.nextKey }],
    nextKey: navigation.nextKey + 1,
  };
}

export function selectTab(navigation: Navigation, tab: AppTab): Navigation {
  return { ...navigation, tab, stack: [] };
}

export function goBack(navigation: Navigation): Navigation {
  if (navigation.stack.length) {
    return { ...navigation, stack: navigation.stack.slice(0, -1) };
  }
  return navigation.tab === 'shop' ? navigation : selectTab(navigation, 'shop');
}

export function selectCheckoutAddress(navigation: Navigation, addressId: string): Navigation {
  const picker = navigation.stack.at(-1);
  const checkout = navigation.stack.at(-2);
  if (picker?.screen !== 'addresses' || picker.mode !== 'checkout' || checkout?.screen !== 'checkout') {
    return navigation;
  }
  return { ...navigation, stack: [...navigation.stack.slice(0, -2), { ...checkout, addressId }] };
}

export function openCart(navigation: Navigation): Navigation {
  const origin = activeScreen(navigation) === 'tryon' ? goBack(navigation) : navigation;
  const screen = activeScreen(origin);
  if (screen === 'cart') return origin;
  if (screen === 'favorites' || screen === 'history') return pushScreen(origin, { screen: 'cart' });
  if (screen !== 'detail') return selectTab(origin, 'cart');

  const previous = goBack(origin);
  return activeScreen(previous) === 'cart' ? previous : pushScreen(origin, { screen: 'cart' });
}

export function viewTryOnProduct(navigation: Navigation, productId: string): Navigation {
  const previous = goBack(navigation);
  const entry = previous.stack.at(-1);
  if (entry?.screen === 'detail' && entry.productId === productId) return previous;
  return pushScreen(entry?.screen === 'detail' ? goBack(previous) : previous, { screen: 'detail', productId });
}

export function removeUnavailableScreens(
  navigation: Navigation,
  hasProduct: (productId: string) => boolean,
): Navigation {
  const stack = navigation.stack.filter(
    (entry) => !('productId' in entry) || hasProduct(entry.productId),
  );
  return stack.length === navigation.stack.length ? navigation : { ...navigation, stack };
}

export function getReturnPath(navigation: Navigation): ReturnPath {
  const accountEntry = navigation.stack[0]?.screen;
  const fromAccountBrowse = navigation.tab === 'account' && (accountEntry === 'favorites' || accountEntry === 'history');
  return {
    tab: navigation.tab === 'account' && !fromAccountBrowse ? 'shop' : navigation.tab,
    screens: navigation.stack.flatMap((entry): BrowseScreen[] => {
      if (entry.screen === 'detail') return [{ screen: 'detail', productId: entry.productId }];
      if (fromAccountBrowse) {
        if (entry.screen === 'favorites') return [{ screen: 'favorites' }];
        if (entry.screen === 'history') return [{ screen: 'history', kind: entry.kind }];
      }
      return entry.screen === 'cart' ? [{ screen: 'cart' }] : [];
    }),
  };
}

export function parseReturnPath(
  raw: unknown,
  productId: string,
  source: TryOnSource,
  hasProduct: (productId: string) => boolean,
): ReturnPath | undefined {
  if (typeof raw !== 'object' || raw === null) return;
  const { tab, screens } = raw as Record<string, unknown>;
  if ((tab !== 'shop' && tab !== 'cart' && tab !== 'account') || !Array.isArray(screens)
    || screens.length > (tab === 'account' ? 4 : 3)) return;

  const parsed: BrowseScreen[] = [];
  for (const entry of screens as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return;
    const { screen, kind, productId: entryProductId } = entry as Record<string, unknown>;
    const previous = parsed.at(-1)?.screen ?? tab;
    // A temporary cart may have lost the detail that opened it if the product was delisted.
    if (tab === 'account' && parsed.length === 0) {
      if (screen === 'favorites') parsed.push({ screen: 'favorites' });
      else if (screen === 'history' && (kind === 'browsed' || kind === 'tried')) parsed.push({ screen, kind });
      else return;
    } else if (screen === 'cart' && tab !== 'cart'
      && (parsed.length === 0 || previous === 'detail' || previous === 'favorites' || previous === 'history')
      && !parsed.some((item) => item.screen === 'cart')) {
      parsed.push({ screen: 'cart' });
    } else if (screen === 'detail' && previous !== 'detail'
      && typeof entryProductId === 'string' && hasProduct(entryProductId)) {
      parsed.push({ screen: 'detail', productId: entryProductId });
    } else {
      return;
    }
  }

  const last = parsed.at(-1);
  const matchesSource = source === 'detail'
    ? last?.screen === 'detail' && last.productId === productId
    : (last?.screen ?? tab) === source;
  if (!matchesSource) return;
  return { tab, screens: parsed };
}

export function restoreTryOn(screen: TryOnScreen, path?: ReturnPath): Navigation {
  const fallbackPaths: Record<TryOnSource, ReturnPath> = {
    cart: { tab: 'cart', screens: [] },
    favorites: { tab: 'account', screens: [{ screen: 'favorites' }] },
    history: { tab: 'account', screens: [{ screen: 'history', kind: 'tried' }] },
    detail: { tab: 'shop', screens: [{ screen: 'detail', productId: screen.productId }] },
  };
  const { tab, screens } = path ?? fallbackPaths[screen.source];
  return pushScreen(screens.reduce(pushScreen, startNavigation(tab)), screen);
}

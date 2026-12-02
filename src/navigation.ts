import type { PhotoInput } from './tryOn/photoSession';

export type AppTab = 'shop' | 'cart';

type BrowseScreen = { screen: 'detail'; productId: string } | { screen: 'cart' };
export type TryOnSource = 'detail' | 'cart';

export type ReturnPath = { tab: AppTab; screens: readonly BrowseScreen[] };

type TryOnScreen = {
  screen: 'tryon';
  productId: string;
  source: TryOnSource;
  recoveredPhoto?: PhotoInput;
  recoveryNotice?: string;
};

type Entry = (BrowseScreen | TryOnScreen) & { key: number };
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

export function pushScreen(navigation: Navigation, screen: BrowseScreen | TryOnScreen): Navigation {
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
  return navigation.tab === 'cart' ? selectTab(navigation, 'shop') : navigation;
}

export function openCart(navigation: Navigation): Navigation {
  const origin = activeScreen(navigation) === 'tryon' ? goBack(navigation) : navigation;
  if (activeScreen(origin) === 'cart') return origin;
  if (activeScreen(origin) !== 'detail') return selectTab(origin, 'cart');

  const previous = goBack(origin);
  return activeScreen(previous) === 'cart' ? previous : pushScreen(origin, { screen: 'cart' });
}

export function viewTryOnProduct(navigation: Navigation, productId: string): Navigation {
  const previous = goBack(navigation);
  const entry = previous.stack.at(-1);
  return entry?.screen === 'detail' && entry.productId === productId
    ? previous
    : pushScreen(previous, { screen: 'detail', productId });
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
  return {
    tab: navigation.tab,
    screens: navigation.stack.flatMap((entry): BrowseScreen[] => {
      if (entry.screen === 'detail') return [{ screen: 'detail', productId: entry.productId }];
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
  if ((tab !== 'shop' && tab !== 'cart') || !Array.isArray(screens) || screens.length > 3) return;

  const parsed: BrowseScreen[] = [];
  for (const entry of screens as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return;
    const { screen, productId: entryProductId } = entry as Record<string, unknown>;
    const previous = parsed.at(-1)?.screen ?? tab;
    // A temporary cart may have lost the detail that opened it if the product was delisted.
    if (screen === 'cart' && tab === 'shop' && (parsed.length === 0 || previous === 'detail')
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
    : (last?.screen ?? tab) === 'cart';
  if (!matchesSource) return;
  return { tab, screens: parsed };
}

export function restoreTryOn(screen: TryOnScreen, path?: ReturnPath): Navigation {
  const fallback: ReturnPath = screen.source === 'cart'
    ? { tab: 'cart', screens: [] }
    : { tab: 'shop', screens: [{ screen: 'detail', productId: screen.productId }] };
  const { tab, screens } = path ?? fallback;
  return pushScreen(screens.reduce(pushScreen, startNavigation(tab)), screen);
}

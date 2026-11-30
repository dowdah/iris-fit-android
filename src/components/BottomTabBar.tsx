import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export type AppTab = 'shop' | 'tryon' | 'cart';

type BottomTabBarProps = {
  activeTab: AppTab;
  cartCount: number;
  onSelectTab: (tab: AppTab) => void;
};

const TABS: readonly { id: AppTab; label: string }[] = [
  { id: 'shop', label: '商城' },
  { id: 'tryon', label: '试戴' },
  { id: 'cart', label: '购物车' },
];

export default function BottomTabBar({ activeTab, cartCount, onSelectTab }: BottomTabBarProps) {
  function handlePress(tab: AppTab) {
    if (tab !== activeTab) {
      void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
    }
    onSelectTab(tab);
  }

  const badgeText = cartCount > 99 ? '99+' : String(cartCount);

  return (
    <View accessibilityRole="tablist" style={styles.bar}>
      {TABS.map((tab) => {
        const selected = activeTab === tab.id;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={
              tab.id === 'cart' && cartCount > 0 ? `${tab.label}，当前 ${cartCount} 件商品` : tab.label
            }
            onPress={() => handlePress(tab.id)}
            style={({ pressed }) => [
              styles.tab,
              selected && styles.tabSelected,
              pressed && styles.tabPressed,
            ]}
          >
            <View style={styles.tabInner}>
              <Text style={[styles.label, selected && styles.labelSelected]}>{tab.label}</Text>
              {tab.id === 'cart' && cartCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badgeText}</Text>
                </View>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#d7dfe2',
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tabSelected: {
    backgroundColor: '#e7f1f2',
  },
  tabPressed: {
    opacity: 0.78,
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    color: '#52636a',
  },
  labelSelected: {
    color: '#162125',
    fontWeight: '700',
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1b646d',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
});

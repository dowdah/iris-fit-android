import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { OrderAddress, OrderButton, OrderLines, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { formatPriceCents } from '../data/catalog';
import type { CheckoutQuote, DeliveryAddress } from '../orders/orderLogic';
import { COLORS, LAYOUT } from '../theme/tokens';

type CheckoutScreenProps = {
  quote: CheckoutQuote;
  excludedCount: number;
  profileName: string;
  address: DeliveryAddress | null;
  busy: boolean;
  notice: string | null;
  onBack: () => void;
  onConfirm: () => void;
  onOpenAddresses: () => void;
};

export default function CheckoutScreen({
  quote, excludedCount, profileName, address, busy, notice, onBack, onConfirm, onOpenAddresses,
}: CheckoutScreenProps) {
  const empty = quote.lines.length === 0;

  return (
    <View style={orderStyles.screen}>
      <OrderScreenHeader title="确认订单" onBack={onBack} disabled={busy} />
      <ScrollView style={orderStyles.scroll} contentContainerStyle={orderStyles.content}>
        <View style={styles.identity}>
          <Text style={styles.identityLabel}>下单身份</Text>
          <Text style={styles.identityName}>{profileName || '访客'}</Text>
          <Text style={styles.identityDescription}>模拟订单只在本机记录，可使用测试地址。</Text>
        </View>

        <View style={[orderStyles.panel, styles.shipping]}>
          <Text accessibilityRole="header" style={orderStyles.heading}>收货地址</Text>
          {address ? <OrderAddress address={address} /> : (
            <Text style={orderStyles.supporting}>请先选择收货地址。</Text>
          )}
          <OrderButton
            label={address ? '更换收货地址' : '选择收货地址'}
            onPress={onOpenAddresses}
            disabled={busy}
            secondary
          />
        </View>

        <Text accessibilityRole="header" style={orderStyles.heading}>商品明细</Text>
        {empty ? (
          <Text style={orderStyles.supporting}>购物车中暂无可下单的商品。</Text>
        ) : (
          <OrderLines lines={quote.lines} />
        )}
        {excludedCount > 0 && (
          <Text style={orderStyles.supporting}>{excludedCount} 款已下架商品将留在购物车。</Text>
        )}
      </ScrollView>

      <View style={styles.checkoutBar}>
        {notice && (
          <Text accessibilityLiveRegion="polite" style={orderStyles.feedback}>{notice}</Text>
        )}
        <View style={styles.totalRow}>
          <Text style={orderStyles.supporting}>商品合计（{quote.totalQuantity} 件）</Text>
          <Text style={styles.total}>{formatPriceCents(quote.totalCents)}</Text>
        </View>
        <OrderButton
          label={busy ? '正在保存订单…' : '确认模拟下单'}
          disabled={empty || address === null}
          busy={busy}
          onPress={onConfirm}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  identity: {
    backgroundColor: COLORS.stage,
    borderRadius: LAYOUT.radiusCard,
    padding: 18,
    gap: 5,
  },
  identityLabel: {
    color: COLORS.gold,
    fontSize: 13,
    fontWeight: '700',
  },
  identityName: {
    color: COLORS.onStage,
    fontSize: 20,
    fontWeight: '800',
  },
  identityDescription: {
    color: COLORS.onStageMuted,
    fontSize: 14,
    marginTop: 3,
  },
  checkoutBar: {
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  shipping: {
    padding: 16,
    gap: 12,
  },
  totalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  total: {
    color: COLORS.ink,
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});

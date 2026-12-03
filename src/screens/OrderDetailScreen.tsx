import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import {
  OrderAddress, OrderButton, OrderLines, OrderScreenHeader, ReceiptCard, ReceiptDivider,
  formatOrderDate, orderStyles,
} from '../components/OrderScreenParts';
import { formatPriceCents } from '../data/catalog';
import type { SimulatedOrder } from '../orders/orderLogic';
import { useAppReducedMotion } from '../theme/motion';
import { COLORS } from '../theme/tokens';

type OrderDetailScreenProps = {
  order: SimulatedOrder;
  isNewOrder: boolean;
  mutating: boolean;
  onBack: () => void;
  onBrowseShop: () => void;
  onOpenOrders: () => void;
  onCancel: () => void;
  onReorder: () => void;
};

export default function OrderDetailScreen({
  order, isNewOrder, mutating, onBack, onBrowseShop, onOpenOrders, onCancel, onReorder,
}: OrderDetailScreenProps) {
  const cancelled = order.cancelledAt !== undefined;
  const status = cancelled ? '模拟订单已取消' : isNewOrder ? '模拟下单成功' : '模拟订单已提交';
  const reducedMotion = useAppReducedMotion();

  function confirmCancellation() {
    Alert.alert('取消模拟订单', '取消后，这笔订单会保留在历史记录里。', [
      { text: '保留订单', style: 'cancel' },
      { text: '取消订单', style: 'destructive', onPress: onCancel },
    ]);
  }

  return (
    <View style={orderStyles.screen}>
      <OrderScreenHeader title="订单详情" onBack={onBack} disabled={mutating} />
      <ScrollView style={orderStyles.scroll} contentContainerStyle={orderStyles.content}>
        <ReceiptCard style={styles.receiptSummary}>
          <Animated.View entering={isNewOrder && !reducedMotion ? FadeInDown.duration(240) : undefined}>
            <Text accessibilityRole="header" style={styles.status}>{status}</Text>
          </Animated.View>
          <Text style={styles.summaryLabel}>商品合计（{order.totalQuantity} 件）</Text>
          <Text style={styles.summaryAmount}>{formatPriceCents(order.totalCents)}</Text>
          <ReceiptDivider />
          <Text style={styles.summaryLabel}>此订单仅保存在本机。</Text>
        </ReceiptCard>

        <View style={[orderStyles.panel, styles.receiptMeta]}>
          <Text style={orderStyles.supporting}>订单编号</Text>
          <Text selectable style={styles.orderId}>{order.id}</Text>
          <Text style={orderStyles.supporting}>下单时间</Text>
          <Text style={orderStyles.lineName}>{formatOrderDate(order.createdAt)}</Text>
          <Text style={orderStyles.supporting}>下单身份</Text>
          <Text style={orderStyles.lineName}>{order.profileName || '访客'}</Text>
          {order.cancelledAt !== undefined && (
            <>
              <Text style={orderStyles.supporting}>取消时间</Text>
              <Text style={orderStyles.lineName}>{formatOrderDate(order.cancelledAt)}</Text>
            </>
          )}
        </View>

        {order.deliveryAddress && (
          <View style={[orderStyles.panel, styles.receiptMeta]}>
            <Text accessibilityRole="header" style={orderStyles.heading}>下单时的收货地址</Text>
            <OrderAddress address={order.deliveryAddress} />
          </View>
        )}
        <Text accessibilityRole="header" style={orderStyles.heading}>商品明细</Text>
        <OrderLines lines={order.lines} />
        <View style={styles.orderActions}>
          <OrderButton label="再次加入购物车" onPress={onReorder} disabled={mutating} secondary />
          {!cancelled && <OrderButton label="取消订单" onPress={confirmCancellation} disabled={mutating} secondary />}
        </View>
        {mutating && <Text accessibilityLiveRegion="polite" style={orderStyles.supporting}>正在保存订单操作…</Text>}
      </ScrollView>
      {isNewOrder && (
        <View style={styles.actions}>
          <View style={styles.action}>
            <OrderButton label="查看我的订单" onPress={onOpenOrders} disabled={mutating} />
          </View>
          <View style={styles.action}>
            <OrderButton label="继续逛商城" onPress={onBrowseShop} disabled={mutating} secondary />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  receiptSummary: {
    backgroundColor: COLORS.stage,
    borderColor: COLORS.lineOnStage,
    padding: 20,
    gap: 7,
  },
  status: {
    color: COLORS.gold,
    fontSize: 20,
    fontWeight: '800',
  },
  summaryLabel: {
    color: COLORS.onStageMuted,
    fontSize: 14,
  },
  summaryAmount: {
    color: COLORS.onStage,
    fontSize: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  receiptMeta: {
    padding: 16,
    gap: 6,
  },
  orderId: {
    color: COLORS.ink,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  orderActions: {
    gap: 8,
  },
  action: {
    flexGrow: 1,
    flexBasis: 142,
  },
});

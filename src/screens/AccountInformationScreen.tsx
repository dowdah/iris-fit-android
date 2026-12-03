import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import appConfig from '../../app.json';
import type { ActivityStatus, HistoryClearKind } from '../activity/activityHistory';
import AppLineIcon, { type AppLineIconName } from '../components/AppLineIcon';
import { OrderButton, OrderScreenHeader, orderStyles } from '../components/OrderScreenParts';
import { Pressable } from '../components/pressable';
import { COLORS, LAYOUT } from '../theme/tokens';

type AccountInformationScreenProps = {
  kind: 'privacy' | 'about';
  status: ActivityStatus;
  browsedCount: number;
  triedCount: number;
  clearing: boolean;
  onBack: () => void;
  onRetry: () => void;
  onClear: (kind: HistoryClearKind) => Promise<boolean>;
};

const historyLabels = {
  browsed: '浏览记录',
  tried: '试戴记录',
  all: '浏览和试戴记录',
} satisfies Record<HistoryClearKind, string>;

const featureRows = [
  { title: '照片试戴', note: '用相册照片或现场拍摄的正脸照对比镜片效果。', icon: 'try-on' },
  { title: '实时预览', note: '打开相机，即时预览选中的镜片。', icon: 'user' },
  { title: '商城与模拟下单', note: '挑选、收藏和比较款式，也可以查看本机的模拟订单。', icon: 'shop' },
] satisfies ReadonlyArray<{ title: string; note: string; icon: AppLineIconName }>;

export default function AccountInformationScreen({
  kind, status, browsedCount, triedCount, clearing, onBack, onRetry, onClear,
}: AccountInformationScreenProps) {
  const title = kind === 'privacy' ? '隐私与数据' : '关于应用';

  return (
    <View style={[orderStyles.screen, styles.screen]}>
      <OrderScreenHeader title={title} onBack={onBack} />
      <ScrollView style={orderStyles.scroll} contentContainerStyle={orderStyles.content}>
        {kind === 'privacy' ? (
          <PrivacyContent
            status={status}
            browsedCount={browsedCount}
            triedCount={triedCount}
            clearing={clearing}
            onRetry={onRetry}
            onClear={onClear}
          />
        ) : (
          <>
            <View style={styles.aboutCard}>
              <View style={styles.brandMark}>
                <AppLineIcon name="try-on" color={COLORS.gold} size={28} />
              </View>
              <View style={styles.copy}>
                <Text accessibilityRole="header" style={styles.appName}>Iris Fit 美瞳馆</Text>
                <Text style={styles.onDark}>版本 {appConfig.expo.version}</Text>
              </View>
            </View>
            <View style={styles.panel}>
              {featureRows.map(({ title: feature, note, icon }, index) => (
                <View key={feature} style={[styles.row, index > 0 && styles.divider]}>
                  <AppLineIcon name={icon} color={COLORS.goldInk} size={23} />
                  <View style={styles.copy}>
                    <Text style={styles.rowTitle}>{feature}</Text>
                    <Text style={styles.supporting}>{note}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function PrivacyContent({
  status, browsedCount, triedCount, clearing, onRetry, onClear,
}: Omit<AccountInformationScreenProps, 'kind' | 'onBack'>) {
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, setPending] = useState<HistoryClearKind | null>(null);
  const actionActive = useRef(false);
  const disabled = status !== 'ready' || clearing || pending !== null;

  async function clearHistory(kind: HistoryClearKind) {
    setPending(kind);
    setNotice(null);
    let cleared = false;
    try {
      cleared = await onClear(kind);
    } catch {
      cleared = false;
    } finally {
      setPending(null);
      actionActive.current = false;
    }
    setNotice({
      text: cleared ? `已清除${historyLabels[kind]}` : '暂时无法清除记录，请重试。',
      error: !cleared,
    });
  }

  function confirmClear(kind: HistoryClearKind) {
    if (disabled || actionActive.current) return;
    actionActive.current = true;
    const cancel = () => { actionActive.current = false; };
    Alert.alert(
      `清除${historyLabels[kind]}`,
      '清除后，这些记录将从当前设备移除。',
      [
        { text: '取消', style: 'cancel', onPress: cancel },
        { text: '清除', style: 'destructive', onPress: () => void clearHistory(kind) },
      ],
      { cancelable: true, onDismiss: cancel },
    );
  }

  const historyRows = [
    { kind: 'browsed', label: '最近浏览', count: browsedCount, icon: 'history' },
    { kind: 'tried', label: '我的试戴', count: triedCount, icon: 'try-on' },
  ] as const;

  return (
    <>
      <View style={[styles.panel, styles.privacyNote]}>
        <AppLineIcon name="shield" color={COLORS.goldInk} size={25} />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.heading}>保存在当前设备</Text>
          <Text style={styles.supporting}>
            浏览和试戴记录按访客或账号分别保存在本机。两类记录均保存款式与时间，试戴记录还会保存试戴方式。
          </Text>
          <Text style={styles.supporting}>试戴照片与实时相机画面均在本机处理。</Text>
        </View>
      </View>
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>管理记录</Text>
        {status === 'loading' ? (
          <Text accessibilityLiveRegion="polite" style={styles.supporting}>正在读取本机记录…</Text>
        ) : status === 'error' ? (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.supporting}>暂时无法读取记录</Text>
            <OrderButton label="重新读取" onPress={onRetry} secondary />
          </>
        ) : (
          <>
            <View style={styles.panel}>
              {historyRows.map(({ kind, label, count, icon }, index) => (
                <View key={kind} style={[styles.row, styles.privacyRow, index > 0 && styles.divider]}>
                  <AppLineIcon name={icon} color={COLORS.goldInk} size={22} />
                  <View style={styles.copy}>
                    <Text style={styles.rowTitle}>{label}</Text>
                    <Text style={styles.supporting}>{count > 0 ? `${count} 条记录` : '暂无记录'}</Text>
                  </View>
                  {count > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`清除${historyLabels[kind]}`}
                      accessibilityState={{ disabled, busy: pending === kind }}
                      disabled={disabled}
                      onPress={() => confirmClear(kind)}
                      style={[styles.clearAction, disabled && styles.disabled]}
                    >
                      <Text style={styles.clearLabel}>{pending === kind ? '清除中…' : '清除'}</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
            {browsedCount > 0 && triedCount > 0 && (
              <OrderButton
                label="清除全部记录"
                onPress={() => confirmClear('all')}
                disabled={disabled}
                busy={pending === 'all'}
                secondary
              />
            )}
          </>
        )}
        {notice && (
          <Text accessibilityLiveRegion="polite" style={[styles.supporting, notice.error && styles.error]}>
            {notice.text}
          </Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: COLORS.canvas },
  panel: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: LAYOUT.radiusCard,
  },
  privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16 },
  section: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15 },
  privacyRow: { paddingVertical: 8 },
  copy: { flex: 1, gap: 4 },
  heading: { color: COLORS.ink, fontSize: 17, fontWeight: '800' },
  rowTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '700' },
  supporting: { color: COLORS.inkMuted, fontSize: 13, lineHeight: 20 },
  divider: { borderTopColor: COLORS.line, borderTopWidth: StyleSheet.hairlineWidth },
  clearAction: { minHeight: LAYOUT.minTouchTarget, minWidth: LAYOUT.minTouchTarget, alignItems: 'center', justifyContent: 'center' },
  clearLabel: { color: COLORS.danger, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  error: { color: COLORS.danger },
  aboutCard: {
    alignItems: 'center', flexDirection: 'row', gap: 14,
    padding: 18, borderRadius: LAYOUT.radiusCard, backgroundColor: COLORS.ink,
  },
  brandMark: {
    width: 52, height: 52, alignItems: 'center', justifyContent: 'center',
    borderRadius: 16, borderColor: COLORS.lineOnStageStrong, borderWidth: StyleSheet.hairlineWidth,
  },
  appName: { color: COLORS.onStage, fontSize: 20, fontWeight: '900' },
  onDark: { color: COLORS.onStageMuted, fontSize: 13 },
});

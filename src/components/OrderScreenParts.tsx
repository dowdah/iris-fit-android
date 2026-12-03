import type { ComponentRef, ReactNode, Ref } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { formatPriceCents } from '../data/catalog';
import type { DeliveryAddress, OrderLine } from '../orders/orderLogic';
import { COLORS, CONTROL, RADIUS, SPACE, TYPE } from '../theme/tokens';
import { Pressable } from './pressable';
import AppButton from './ui/AppButton';
import AppField from './ui/AppField';
import ScreenHeader from './ui/ScreenHeader';

export function OrderScreenHeader({ title, onBack, disabled }: {
  title: string;
  onBack: () => void;
  disabled?: boolean;
}) {
  return <ScreenHeader title={title} onBack={onBack} disabled={disabled} />;
}

export function OrderButton({ label, onPress, secondary, disabled, busy }: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <AppButton
      label={label}
      onPress={onPress}
      variant={secondary ? 'secondary' : 'primary'}
      disabled={disabled}
      busy={busy}
      fullWidth
    />
  );
}

export function ReceiptCard({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (!onPress) return <View style={[orderStyles.receipt, style]}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      pressAnimation={{ scale: 0.985, useSpring: true }}
      onPress={onPress}
      style={[orderStyles.receipt, style]}
    >
      {children}
    </Pressable>
  );
}

export function ReceiptDivider() {
  return <View style={orderStyles.receiptDivider} />;
}

export function OrderLines({ lines }: { lines: readonly OrderLine[] }) {
  return (
    <View style={orderStyles.panel}>
      {lines.map((line, index) => {
        const details = line.variantLabel && line.packSpec && line.variantLabel !== line.packSpec
          ? `${line.variantLabel} · ${line.packSpec}`
          : line.variantLabel ?? line.packSpec;
        return (
          <View key={JSON.stringify([line.productId, line.variantId])} style={[orderStyles.line, index > 0 && orderStyles.divider]}>
            <View style={orderStyles.lineInfo}>
              <Text style={orderStyles.lineName}>{line.productName}</Text>
              {details && <Text style={orderStyles.supporting}>{details}</Text>}
              <Text style={orderStyles.supporting}>
                {formatPriceCents(line.unitPriceCents)} × {line.quantity}
              </Text>
            </View>
            <Text style={orderStyles.lineSubtotal}>{formatPriceCents(line.subtotalCents)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function formatOrderDate(timestamp: number) {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${hours}:${minutes}`;
}

export function OrderAddress({ address }: { address: DeliveryAddress }) {
  return (
    <View style={orderStyles.addressCopy}>
      <View style={orderStyles.addressContact}>
        <Text style={[orderStyles.lineName, orderStyles.addressName]}>{address.recipient}</Text>
        <Text style={orderStyles.supporting}>{address.phone}</Text>
      </View>
      <Text style={orderStyles.supporting}>{address.detail}</Text>
    </View>
  );
}

export function OrderInput({ label, error, inputRef, style, ...props }: TextInputProps & {
  label: string;
  error?: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
}) {
  return <AppField label={label} error={error} inputRef={inputRef} style={style} {...props} />;
}

export const orderStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: SPACE.lg,
    paddingBottom: SPACE.xxl,
    gap: SPACE.lg,
  },
  header: {
    minHeight: CONTROL.header,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.xs,
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACE.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
  },
  back: {
    minHeight: CONTROL.touch,
    minWidth: CONTROL.touch,
    justifyContent: 'center',
  },
  backText: {
    ...TYPE.bodyStrong,
    color: COLORS.inkMuted,
  },
  headerTitle: {
    ...TYPE.title,
    color: COLORS.ink,
    flex: 1,
    paddingVertical: SPACE.xs,
  },
  heading: {
    ...TYPE.section,
    color: COLORS.ink,
  },
  supporting: {
    ...TYPE.body,
    color: COLORS.inkMuted,
  },
  panel: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.card,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  receipt: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.card,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  receiptDivider: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.lineStrong,
    marginHorizontal: SPACE.lg,
  },
  field: {
    gap: SPACE.xs + 2,
  },
  input: {
    minHeight: CONTROL.field,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    color: COLORS.ink,
    fontSize: 16,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
  },
  multilineInput: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  inputError: {
    borderColor: COLORS.danger,
  },
  addressCopy: {
    gap: SPACE.xs + 2,
  },
  addressContact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: SPACE.sm,
  },
  addressName: {
    flexShrink: 1,
  },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    columnGap: SPACE.lg,
    rowGap: SPACE.sm,
    padding: SPACE.lg,
  },
  lineInfo: {
    flexBasis: 140,
    flexGrow: 1,
    flexShrink: 1,
    gap: SPACE.xs,
  },
  lineName: {
    ...TYPE.bodyStrong,
    color: COLORS.ink,
  },
  lineSubtotal: {
    ...TYPE.bodyStrong,
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: CONTROL.touch,
    borderRadius: RADIUS.control,
    backgroundColor: COLORS.stage,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  buttonLabel: {
    ...TYPE.bodyStrong,
    color: COLORS.onStage,
    textAlign: 'center',
  },
  secondaryButton: {
    backgroundColor: COLORS.surfaceMuted,
  },
  secondaryLabel: {
    color: COLORS.ink,
  },
  inactiveButton: {
    backgroundColor: COLORS.surfaceMuted,
  },
  inactiveButtonLabel: {
    color: COLORS.inkMuted,
  },
  disabled: {
    opacity: 0.55,
  },
  empty: {
    flexGrow: 1,
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.xxl,
  },
  centered: {
    textAlign: 'center',
  },
  feedback: {
    ...TYPE.caption,
    color: COLORS.danger,
  },
});
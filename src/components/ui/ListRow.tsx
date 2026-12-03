import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import AppLineIcon from '../AppLineIcon';
import { Pressable } from '../pressable';
import { COLORS, CONTROL, SPACE, TYPE } from '../../theme/tokens';

type ListRowProps = {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  divider?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export default function ListRow({
  title, subtitle, leading, trailing, onPress, chevron, divider, disabled, accessibilityLabel, style,
}: ListRowProps) {
  const body = (
    <>
      {leading}
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.title}>{title}</Text>
        {subtitle && <Text numberOfLines={2} style={styles.subtitle}>{subtitle}</Text>}
      </View>
      {trailing}
      {chevron && <AppLineIcon name="chevron-right" color={COLORS.inkMuted} size={16} />}
    </>
  );

  const containerStyle = [styles.row, divider && styles.divider, disabled && styles.disabled, style];

  if (!onPress) return <View style={containerStyle}>{body}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={containerStyle}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: CONTROL.touch + SPACE.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  copy: { flex: 1, gap: 2 },
  title: { ...TYPE.bodyStrong, color: COLORS.ink },
  subtitle: { ...TYPE.caption, color: COLORS.inkMuted },
  disabled: { opacity: 0.55 },
});
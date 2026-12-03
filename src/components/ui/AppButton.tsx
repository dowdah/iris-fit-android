import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable, type FeedbackConfig } from '../pressable';
import { COLORS, CONTROL, OPACITY, RADIUS, TYPE } from '../../theme/tokens';

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type AppButtonSize = 'md' | 'lg';
export type AppButtonTone = 'light' | 'dark';

type AppButtonProps = {
  label: string;
  onPress: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  tone?: AppButtonTone;
  busy?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  feedback?: FeedbackConfig | false;
};

export default function AppButton({
  label, onPress, variant = 'primary', size = 'md', tone = 'light', busy, disabled, fullWidth,
  icon, style, accessibilityLabel, feedback,
}: AppButtonProps) {
  const inactive = Boolean(disabled || busy);
  const primary = variant === 'primary';
  const danger = variant === 'danger';
  const dark = tone === 'dark';
  const textColor = primary
    ? (dark ? COLORS.stage : COLORS.onStage)
    : danger ? COLORS.danger : dark ? COLORS.gold : COLORS.ink;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      feedback={feedback === false ? { haptic: false } : feedback ?? { haptic: true, hapticType: 'light' }}
      pressAnimation={{ scale: 0.97, useSpring: true }}
      onPress={onPress}
      style={[
        styles.base,
        size === 'lg' ? styles.large : styles.medium,
        primary && (dark ? styles.primaryDark : styles.primary),
        variant === 'secondary' && (dark ? styles.secondaryDark : styles.secondary),
        variant === 'ghost' && (dark ? styles.ghostDark : styles.ghost),
        danger && styles.danger,
        fullWidth && styles.fullWidth,
        inactive && styles.inactive,
        style,
      ]}
    >
      <View style={styles.content}>
        {busy ? <ActivityIndicator color={textColor} size="small" /> : icon}
        <Text numberOfLines={1} style={[styles.label, { color: textColor }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.control,
    paddingHorizontal: 16,
    alignSelf: 'flex-start',
  },
  medium: { minHeight: CONTROL.touch, paddingVertical: 10 },
  large: { minHeight: CONTROL.lg, paddingVertical: 12, paddingHorizontal: 20 },
  primary: { backgroundColor: COLORS.stage },
  primaryDark: { backgroundColor: COLORS.gold },
  secondary: { backgroundColor: COLORS.surfaceMuted, borderWidth: 1, borderColor: COLORS.line },
  secondaryDark: { backgroundColor: 'transparent', borderWidth: 1, borderColor: COLORS.lineOnStageStrong },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: COLORS.line },
  ghostDark: { backgroundColor: 'transparent', borderWidth: 1, borderColor: COLORS.lineOnStageStrong },
  danger: { backgroundColor: COLORS.dangerSurface },
  fullWidth: { alignSelf: 'stretch' },
  inactive: { opacity: OPACITY.disabled },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { ...TYPE.bodyStrong, flexShrink: 1, textAlign: 'center' },
});
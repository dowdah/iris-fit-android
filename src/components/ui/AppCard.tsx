import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from '../pressable';
import { COLORS, RADIUS, SPACE } from '../../theme/tokens';

type AppCardProps = {
  children: ReactNode;
  tone?: 'paper' | 'stage' | 'soft';
  padding?: 'sm' | 'md' | 'lg';
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export default function AppCard({
  children, tone = 'paper', padding = 'md', onPress, style, accessibilityLabel,
}: AppCardProps) {
  const cardStyle = [
    styles.base,
    padding === 'sm' && styles.paddingSm,
    padding === 'lg' && styles.paddingLg,
    tone === 'paper' && styles.paper,
    tone === 'stage' && styles.stage,
    tone === 'soft' && styles.soft,
    style,
  ];

  if (!onPress) return <View style={cardStyle}>{children}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      pressAnimation={{ scale: 0.99, useSpring: true }}
      onPress={onPress}
      style={cardStyle}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: RADIUS.card,
    padding: SPACE.lg,
  },
  paddingSm: { padding: SPACE.md },
  paddingLg: { padding: SPACE.xl },
  paper: {
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  stage: {
    backgroundColor: COLORS.stage,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineOnStage,
  },
  soft: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
});
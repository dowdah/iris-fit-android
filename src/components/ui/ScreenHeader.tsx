import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from '../pressable';
import { COLORS, CONTROL, SPACE, TYPE } from '../../theme/tokens';

type ScreenHeaderProps = {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  right?: ReactNode;
  tone?: 'light' | 'stage';
  subtitle?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export default function ScreenHeader({
  title, onBack, backLabel = '返回', right, tone = 'light', subtitle, disabled, style,
}: ScreenHeaderProps) {
  const stage = tone === 'stage';
  return (
    <View style={[styles.header, stage && styles.headerStage, style]}>
      {onBack && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onBack}
          style={[styles.back, disabled && styles.disabled]}
        >
          <Text style={[styles.backText, stage && styles.backTextStage]}>‹ 返回</Text>
        </Pressable>
      )}
      <View style={styles.titleBlock}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.title, stage && styles.titleStage]}
        >
          {title}
        </Text>
        {subtitle && (
          <Text numberOfLines={2} style={[styles.subtitle, stage && styles.subtitleStage]}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: CONTROL.header,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
  },
  headerStage: { borderBottomWidth: 0 },
  back: {
    minHeight: CONTROL.touch,
    minWidth: 64,
    justifyContent: 'center',
  },
  backText: { ...TYPE.bodyStrong, color: COLORS.inkMuted },
  backTextStage: { color: COLORS.onStageMuted },
  disabled: { opacity: 0.55 },
  titleBlock: { flex: 1, gap: 2 },
  title: { ...TYPE.title, color: COLORS.ink },
  titleStage: { color: COLORS.onStage },
  subtitle: { ...TYPE.caption, color: COLORS.inkMuted },
  subtitleStage: { color: COLORS.onStageMuted },
});
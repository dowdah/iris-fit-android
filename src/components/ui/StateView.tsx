import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import AppLineIcon, { type AppLineIconName } from '../AppLineIcon';
import AppButton from './AppButton';
import { COLORS, RADIUS, SPACE, TYPE } from '../../theme/tokens';

type StateViewProps = {
  kind: 'empty' | 'error' | 'loading';
  title: string;
  body?: string;
  icon?: AppLineIconName;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  style?: StyleProp<ViewStyle>;
};

export default function StateView({
  kind, title, body, icon, actionLabel, onAction, secondaryLabel, onSecondary, style,
}: StateViewProps) {
  const error = kind === 'error';
  return (
    <View style={[styles.container, style]}>
      {kind === 'loading' ? (
        <View style={styles.orb}>
          <ActivityIndicator color={COLORS.goldInk} size="small" />
        </View>
      ) : icon ? (
        <View style={[styles.orb, error && styles.orbError]}>
          <AppLineIcon name={icon} color={error ? COLORS.danger : COLORS.gold} size={24} />
        </View>
      ) : null}
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion={kind === 'loading' ? 'polite' : undefined}
        style={styles.title}
      >
        {title}
      </Text>
      {body && (
        <Text accessibilityLiveRegion={error ? 'polite' : undefined} style={styles.body}>
          {body}
        </Text>
      )}
      {actionLabel && onAction && (
        <AppButton label={actionLabel} onPress={onAction} style={styles.action} />
      )}
      {secondaryLabel && onSecondary && (
        <AppButton label={secondaryLabel} onPress={onSecondary} variant="ghost" style={styles.action} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.xxl,
    paddingVertical: SPACE.xxl,
  },
  orb: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.stage,
    borderWidth: 1,
    borderColor: COLORS.lineOnStage,
  },
  orbError: {
    backgroundColor: COLORS.dangerSurface,
    borderColor: COLORS.dangerSurface,
  },
  title: { ...TYPE.section, color: COLORS.ink, textAlign: 'center' },
  body: { ...TYPE.body, color: COLORS.inkMuted, textAlign: 'center' },
  action: { alignSelf: 'center', minWidth: 160 },
});
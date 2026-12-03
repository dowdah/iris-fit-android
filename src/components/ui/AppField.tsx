import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { COLORS, CONTROL, RADIUS, SPACE, TYPE } from '../../theme/tokens';

type AppFieldProps = TextInputProps & {
  label: string;
  error?: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
};

export default function AppField({ label, error, inputRef, style, ...props }: AppFieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        placeholderTextColor={COLORS.inkMuted}
        {...props}
        style={[
          styles.input,
          props.multiline && styles.multiline,
          error && styles.inputError,
          style,
        ]}
      />
      {error && (
        <Text accessibilityLiveRegion="polite" style={styles.feedback}>{error}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: SPACE.xs + 2 },
  label: { ...TYPE.caption, color: COLORS.ink },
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
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  inputError: { borderColor: COLORS.danger },
  feedback: { ...TYPE.caption, color: COLORS.danger },
});
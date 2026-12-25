import { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useReducedMotion, useTheme } from '../theme-context';

interface NamePromptProps {
  visible: boolean;
  title: string;
  placeholder?: string;
  confirmLabel?: string;
  initialValue?: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

/**
 * Cross-platform text-input dialog. Android has no Alert.prompt, so a themed
 * modal is the portable way to collect a name (e.g. a new playlist).
 */
export function NamePrompt({
  visible,
  title,
  placeholder,
  confirmLabel = 'Create',
  initialValue = '',
  onSubmit,
  onCancel,
}: NamePromptProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const valid = value.trim().length > 0;

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Enter a name.');
      return;
    }
    setValue('');
    setError(null);
    onSubmit(trimmed);
  };

  const cancel = () => {
    setValue('');
    setError(null);
    onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={cancel}>
      <Pressable
        accessible={false}
        style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}
        onPress={cancel}>
        <Pressable
          accessible={false}
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.lg,
              padding: theme.space.xl,
            },
          ]}
          onPress={(e) => e.stopPropagation()}>
          <Text style={[theme.type.heading, { color: theme.colors.text, marginBottom: theme.space.lg }]}>
            {title}
          </Text>
          <TextInput
            value={value}
            onChangeText={(next) => {
              setValue(next);
              if (error) setError(null);
            }}
            placeholder={placeholder}
            accessibilityLabel={placeholder ?? title}
            placeholderTextColor={theme.colors.textTertiary}
            maxLength={80}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={submit}
            style={[
              theme.type.body,
              styles.input,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                color: theme.colors.text,
                paddingHorizontal: theme.space.lg,
                marginBottom: error ? theme.space.xs : theme.space.lg,
              },
            ]}
          />
          {error ? (
            <Text
              accessibilityLiveRegion="assertive"
              style={[
                theme.type.caption,
                { color: theme.colors.danger, marginBottom: theme.space.lg },
              ]}>
              {error}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={cancel}
              hitSlop={8}
              style={{ padding: theme.space.sm }}>
              <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>
                Cancel
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !valid }}
              disabled={!valid}
              onPress={submit}
              hitSlop={8}
              style={{ padding: theme.space.sm }}>
              <Text
                style={[
                  theme.type.subStrong,
                  { color: valid ? theme.colors.accent : theme.colors.textTertiary },
                ]}>
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 400 },
  input: { height: 48, borderWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16 },
});

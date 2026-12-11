import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View, type TextInputProps } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { ErrorNote } from '../../components/error-note';
import { colors, spacing } from '../../theme/tokens';
import { AuthForm } from './auth-form';
import { AuthMethodSwitch } from './auth-method-switch';

export interface IdentifierEntryProps {
  errorMessage?: string | null;
  isSubmitting?: boolean;
  onBack: () => void;
  onContinue: (identifier: string) => void;
  onSwitchMethod: () => void;
}

interface IdentifierEntryScreenProps extends IdentifierEntryProps {
  fieldLabel: string;
  note: string;
  /** Returns the identifier to send, or null while the typed value is not valid. */
  parse: (value: string) => string | null;
  renderField: (field: TextInputProps) => ReactNode;
  supportingText: string;
  switchLabel: string;
  title: string;
}

export function IdentifierEntryScreen({
  errorMessage = null,
  fieldLabel,
  isSubmitting = false,
  note,
  onBack,
  onContinue,
  onSwitchMethod,
  parse,
  renderField,
  supportingText,
  switchLabel,
  title,
}: IdentifierEntryScreenProps) {
  const [value, setValue] = useState('');
  const identifier = useMemo(() => parse(value), [parse, value]);

  const submit = () => {
    if (identifier !== null && !isSubmitting) {
      onContinue(identifier);
    }
  };

  return (
    <AuthForm
      eyebrow="Your account"
      footer={
        <>
          <AuthMethodSwitch disabled={isSubmitting} label={switchLabel} onPress={onSwitchMethod} />
          <AppButton
            accessibilityLabel={isSubmitting ? 'Sending code' : 'Continue'}
            disabled={identifier === null || isSubmitting}
            label={isSubmitting ? 'Sending code…' : 'Continue'}
            loading={isSubmitting}
            onPress={submit}
          />
        </>
      }
      onBack={onBack}
      title={title}
    >
      <AppText style={styles.supportingText}>{supportingText}</AppText>
      <View style={styles.fieldGroup}>
        <AppText variant="button">{fieldLabel}</AppText>
        {renderField({
          accessibilityLabel: fieldLabel,
          autoFocus: true,
          editable: !isSubmitting,
          onChangeText: setValue,
          onSubmitEditing: submit,
          placeholderTextColor: colors.muted,
          returnKeyType: 'done',
          value,
        })}
        <ErrorNote message={errorMessage} />
        <AppText variant="caption">{note}</AppText>
      </View>
    </AuthForm>
  );
}

const styles = StyleSheet.create({
  fieldGroup: { gap: spacing.sm, marginTop: spacing.lg },
  supportingText: { color: colors.muted, maxWidth: 330 },
});

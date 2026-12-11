import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { ErrorNote } from '../../components/error-note';
import { TextField } from '../../components/text-field';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { AuthForm } from './auth-form';

interface OtpVerificationScreenProps {
  changeDestinationAccessibilityLabel: string;
  destination: string;
  errorMessage: string | null;
  isResending?: boolean;
  isSubmitting: boolean;
  onBack: () => void;
  onResend: () => void;
  onSubmit: (code: string) => void;
  resendSecondsRemaining: number;
}

export function OtpVerificationScreen({
  changeDestinationAccessibilityLabel,
  destination,
  errorMessage,
  isResending = false,
  isSubmitting,
  onBack,
  onResend,
  onSubmit,
  resendSecondsRemaining,
}: OtpVerificationScreenProps) {
  const [code, setCode] = useState('');
  const isBusy = isSubmitting || isResending;
  const canSubmit = code.length === 6 && !isBusy;
  const canResend = resendSecondsRemaining === 0 && !isBusy;
  const resendLabel = isResending
    ? 'Sending a new code'
    : canResend
      ? 'Send a new code'
      : `Resend in ${resendSecondsRemaining} seconds`;

  const submitCode = () => {
    if (canSubmit) {
      onSubmit(code);
    }
  };

  return (
    <AuthForm
      backLabel={changeDestinationAccessibilityLabel}
      eyebrow="Secure verification"
      footer={
        <AppButton
          accessibilityLabel={isSubmitting ? 'Verifying code' : 'Verify code'}
          disabled={!canSubmit}
          label={isSubmitting ? 'Verifying…' : 'Verify code'}
          loading={isSubmitting}
          onPress={submitCode}
        />
      }
      onBack={onBack}
      title="Check your messages"
    >
      <AppText style={styles.supportingText}>
        Enter the six-digit code sent to <AppText style={styles.destination}>{destination}</AppText>
        .
      </AppText>

      <View style={styles.fieldGroup}>
        <TextField
          accessibilityHint="Enter the six-digit verification code"
          accessibilityLabel="Verification code"
          autoComplete="one-time-code"
          autoFocus
          keyboardType="number-pad"
          maxLength={6}
          onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
          onSubmitEditing={submitCode}
          placeholder="000000"
          placeholderTextColor={colors.muted}
          returnKeyType="done"
          style={[styles.codeInput, errorMessage !== null && styles.codeInputError]}
          textContentType="oneTimeCode"
          value={code}
        />

        <ErrorNote message={errorMessage} />

        <Pressable
          accessibilityLabel={resendLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canResend }}
          disabled={!canResend}
          hitSlop={8}
          onPress={onResend}
          style={({ pressed }) => [
            styles.resendButton,
            pressed && canResend && styles.resendButtonPressed,
          ]}
        >
          <AppText style={[styles.resendText, !canResend && styles.resendTextDisabled]}>
            {isResending
              ? 'Sending…'
              : canResend
                ? 'Send a new code'
                : `Resend in ${resendSecondsRemaining}s`}
          </AppText>
        </Pressable>
      </View>
    </AuthForm>
  );
}

const styles = StyleSheet.create({
  codeInput: {
    fontFamily: typography.family.display,
    fontSize: 30,
    letterSpacing: 8,
    minHeight: 68,
    paddingHorizontal: spacing.lg,
    textAlign: 'center',
  },
  codeInputError: {
    borderColor: colors.danger,
  },
  fieldGroup: {
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  destination: {
    fontFamily: typography.family.medium,
  },
  resendButton: {
    alignSelf: 'center',
    borderRadius: radii.pill,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  resendButtonPressed: {
    backgroundColor: colors.plumSoft,
  },
  resendText: {
    color: colors.plum,
    fontFamily: typography.family.medium,
  },
  resendTextDisabled: {
    color: colors.muted,
  },
  supportingText: {
    color: colors.muted,
    maxWidth: 340,
  },
});

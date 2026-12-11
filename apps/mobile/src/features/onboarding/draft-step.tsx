import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type ViewStyle } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { OnboardingStepLayout } from './onboarding-step-layout';

interface DraftStepProps extends PropsWithChildren {
  count: string;
  current: number;
  draft: { isLoading: boolean; loadError: string | null; refresh: () => Promise<void> };
  errorStyle?: ViewStyle;
  errorTitle: string;
  eyebrow: string;
  footer: ReactNode;
  loadingText: string;
  onBack?: (() => void) | undefined;
  retryLabel: string;
  supportingText: string;
  title: string;
}

/** A step that first fetches what the member already added, then shows it for editing. */
export function DraftStep({
  children,
  count,
  current,
  draft: { isLoading, loadError, refresh },
  errorStyle,
  errorTitle,
  eyebrow,
  footer,
  loadingText,
  onBack,
  retryLabel,
  supportingText,
  title,
}: DraftStepProps) {
  return (
    <OnboardingStepLayout
      current={current}
      footer={loadError === null ? footer : null}
      onBack={onBack}
    >
      <View style={styles.headingRow}>
        <View style={styles.headingCopy}>
          <AppText variant="eyebrow">{eyebrow}</AppText>
          <AppText variant="display">{title}</AppText>
        </View>
        <View style={styles.countPill}>
          <AppText style={styles.countText} variant="caption">
            {count}
          </AppText>
        </View>
      </View>
      <AppText style={styles.supportingText}>{supportingText}</AppText>

      {isLoading ? (
        <View accessibilityRole="progressbar" style={styles.loadingCard}>
          <ActivityIndicator color={colors.plum} />
          <AppText style={styles.supportingText}>{loadingText}</AppText>
        </View>
      ) : loadError === null ? (
        children
      ) : (
        <View accessibilityRole="alert" accessible style={[styles.errorCard, errorStyle]}>
          <AppText style={styles.errorTitle} variant="title">
            {errorTitle}
          </AppText>
          <AppText style={styles.errorText}>{loadError}</AppText>
          <AppButton label={retryLabel} onPress={() => void refresh()} />
        </View>
      )}
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  countPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.sand,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  countText: { color: colors.plum, fontFamily: typography.family.medium },
  errorCard: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    gap: spacing.md,
    padding: spacing.md,
  },
  errorText: { color: colors.danger },
  errorTitle: { color: colors.danger, fontSize: 21 },
  headingCopy: { gap: spacing.sm },
  headingRow: { alignItems: 'flex-start', flexDirection: 'column', gap: spacing.sm },
  loadingCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    gap: spacing.md,
    justifyContent: 'center',
    minHeight: 220,
    padding: spacing.lg,
  },
  supportingText: { color: colors.muted, maxWidth: 360 },
});

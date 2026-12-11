import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { FormScrollView } from '../../components/form-scroll-view';
import { IconButton } from '../../components/icon-button';
import { Screen } from '../../components/screen';
import { colors, spacing } from '../../theme/tokens';
import { SignOutIconButton } from '../account/account-actions';
import { useOnboardingMode, useStepBack } from './onboarding-mode';
import { OnboardingProgress } from './onboarding-progress';

interface StepHeaderProps extends PropsWithChildren {
  backLabel?: string;
  current: number;
  disabled?: boolean;
  onBack?: (() => void) | undefined;
}

/** Back, progress, and any trailing action. */
export function StepHeader({
  backLabel = 'Go to previous profile step',
  children,
  current,
  disabled,
  onBack,
}: StepHeaderProps) {
  const back = useStepBack(backLabel);
  return (
    <View style={styles.header}>
      {onBack === undefined ? null : (
        <IconButton label={back.label} icon={back.icon} onPress={onBack} disabled={disabled} />
      )}
      <View style={styles.progress}>
        <OnboardingProgress current={current} total={9} />
      </View>
      {children}
    </View>
  );
}

interface StepHeadingProps {
  children: string;
  eyebrow: string;
  title: string;
}

export function StepHeading({ children, eyebrow, title }: StepHeadingProps) {
  return (
    <>
      <AppText variant="eyebrow">{eyebrow}</AppText>
      <AppText variant="display">{title}</AppText>
      <AppText style={styles.supportingText}>{children}</AppText>
    </>
  );
}

interface OnboardingStepLayoutProps {
  children: ReactNode;
  current: number;
  footer: ReactNode;
  onBack?: (() => void) | undefined;
}

export function OnboardingStepLayout({
  children,
  current,
  footer,
  onBack,
}: OnboardingStepLayoutProps) {
  const editing = useOnboardingMode() === 'edit';
  return (
    <Screen style={styles.screen}>
      <FormScrollView contentContainerStyle={styles.scrollContent}>
        <StepHeader current={current} onBack={onBack}>
          {editing ? null : <SignOutIconButton />}
        </StepHeader>

        <View style={styles.content}>{children}</View>
        <View style={styles.footer}>{footer}</View>
      </FormScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, marginTop: spacing.xs },
  footer: { gap: spacing.md, marginTop: 'auto', paddingTop: spacing.lg },
  header: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  progress: { flex: 1 },
  screen: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  scrollContent: { flexGrow: 1, paddingBottom: spacing.xl },
  supportingText: { color: colors.muted, maxWidth: 350 },
});

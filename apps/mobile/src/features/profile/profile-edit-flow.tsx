import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { Screen } from '../../components/screen';
import { colors, spacing } from '../../theme/tokens';
import { ErrorNotice } from '../discovery/discovery-shared';
import { OnboardingModeContext } from '../onboarding/onboarding-mode';
import {
  ProfileOnboardingFlow,
  type EditableStep,
  type ProfileOnboardingFlowProps,
} from '../onboarding/profile-onboarding-flow';
import { useLoad } from '../onboarding/use-load';

interface ProfileEditFlowProps extends Omit<ProfileOnboardingFlowProps, 'initialUser' | 'edit'> {
  step: EditableStep;
  onDone: () => void;
}

/**
 * Opens one setup step on its own, filled in with what the member already saved. It saves
 * through the same calls as setup; a live profile stays live, so there is nothing to publish.
 */
export function ProfileEditFlow({ step, onDone, ...actions }: ProfileEditFlowProps) {
  const { data: review, loadError } = useLoad(
    actions.loadProfileReview,
    null,
    'Couldn’t load your profile.',
  );

  if (review === null)
    return (
      <Screen style={styles.pending}>
        {loadError === null ? (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading your profile">
            <ActivityIndicator color={colors.plum} />
          </View>
        ) : (
          <>
            <ErrorNotice message={loadError} />
            <AppText style={styles.muted}>Nothing was changed.</AppText>
            <AppButton label="Close" variant="secondary" onPress={onDone} />
          </>
        )}
      </Screen>
    );

  return (
    <OnboardingModeContext.Provider value="edit">
      <ProfileOnboardingFlow {...actions} edit={{ step, profile: review.profile, onDone }} />
    </OnboardingModeContext.Provider>
  );
}

const styles = StyleSheet.create({
  pending: { justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  muted: { color: colors.muted },
});

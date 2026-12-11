import type { ProfileReview } from '@pro-date/contracts';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { colors, radii, spacing } from '../../theme/tokens';
import { OnboardingStepLayout } from './onboarding-step-layout';
import type { EditableStep } from './profile-onboarding-flow';
import { ProfilePreviewCard } from './profile-preview-card';
import { useLoad } from './use-load';
import { useSingleFlight } from './use-single-flight';
import { useStepSave } from './use-step-save';

interface ProfileReviewScreenProps {
  onDiscover?: (() => void) | undefined;
  loadProfileReview: () => Promise<ProfileReview>;
  onEdit: (step: EditableStep, profile: ProfileReview['profile']) => void;
  publishProfile: () => Promise<ProfileReview>;
}

export function ProfileReviewScreen({
  onDiscover,
  loadProfileReview,
  onEdit,
  publishProfile,
}: ProfileReviewScreenProps) {
  const {
    data: review,
    isLoading,
    loadError,
    refresh: reload,
    setData: setReview,
  } = useLoad(loadProfileReview, null, 'Couldn’t load your profile review.');
  // Repeated Retry taps share one request instead of sending one each.
  const refresh = useSingleFlight(reload);
  const {
    errorMessage,
    isSaving: isPublishing,
    save,
    setIsSaving: setIsPublishing,
  } = useStepSave('Couldn’t publish your profile.');
  const [isReviewingPublished, setIsReviewingPublished] = useState(false);

  const publish = () =>
    save(async () => {
      setReview(await publishProfile());
      setIsReviewingPublished(false);
      setIsPublishing(false);
    });

  if (
    review !== null &&
    review.publishedAt !== null &&
    !isReviewingPublished &&
    review.missingSections.length === 0
  ) {
    return (
      <OnboardingStepLayout current={9} footer={null}>
        <View style={styles.publishedMark}>
          <AppText style={styles.publishedIcon} variant="title">
            ✓
          </AppText>
        </View>
        <AppText variant="eyebrow">Profile shipped</AppText>
        <AppText variant="display">Your profile is live.</AppText>
        <AppText style={styles.supportingText}>
          You’re ready to meet your kind of people. A good connection starts with something
          specific.
        </AppText>
        {onDiscover === undefined ? null : (
          <AppButton label="Explore profiles" onPress={onDiscover} />
        )}
        <AppButton
          variant="secondary"
          label="Review my profile"
          onPress={() => setIsReviewingPublished(true)}
        />
      </OnboardingStepLayout>
    );
  }

  return (
    <OnboardingStepLayout
      current={9}
      footer={
        review === null || loadError !== null ? null : (
          <View style={styles.footer}>
            {errorMessage === null ? null : (
              <View accessibilityRole="alert" accessible style={styles.errorCard}>
                <AppText style={styles.errorText}>{errorMessage}</AppText>
              </View>
            )}
            <AppText style={styles.privacyNote} variant="caption">
              Only the profile details you chose to show are visible to other members. Your birthday
              and exact location stay private.
            </AppText>
            <AppButton
              accessibilityLabel={isPublishing ? 'Publishing profile' : 'Publish profile'}
              disabled={review.missingSections.length > 0 || isPublishing}
              label={isPublishing ? 'Publishing…' : 'Publish profile'}
              loading={isPublishing}
              onPress={() => void publish()}
            />
          </View>
        )
      }
    >
      <AppText variant="eyebrow">Final review</AppText>
      <AppText variant="display">Looking like you?</AppText>
      <AppText style={styles.supportingText}>
        Here’s what people will see. Check your details, photos, and conversation starters before
        going live.
      </AppText>

      {isLoading ? (
        <View accessibilityRole="progressbar" style={styles.loadingCard}>
          <ActivityIndicator color={colors.plum} />
          <AppText style={styles.supportingText}>Building your preview…</AppText>
        </View>
      ) : loadError !== null ? (
        <View accessibilityRole="alert" accessible style={styles.errorCard}>
          <AppText style={styles.errorTitle} variant="title">
            Preview unavailable
          </AppText>
          <AppText style={styles.errorText}>{loadError}</AppText>
          <AppButton label="Retry profile review" onPress={() => void refresh()} />
        </View>
      ) : review === null ? null : (
        <>
          {review.missingSections.length === 0 ? null : (
            <View accessibilityRole="alert" accessible style={styles.errorCard}>
              <AppText style={styles.errorTitle} variant="title">
                A few details are missing
              </AppText>
              <AppText style={styles.errorText}>
                Finish {review.missingSections.map((section) => section.toLowerCase()).join(', ')}
                before publishing.
              </AppText>
            </View>
          )}
          <ProfilePreviewCard onEdit={(step) => onEdit(step, review.profile)} review={review} />
        </>
      )}
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  errorCard: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    gap: spacing.md,
    padding: spacing.md,
  },
  errorText: {
    color: colors.danger,
  },
  errorTitle: {
    color: colors.danger,
  },
  footer: {
    gap: spacing.md,
  },
  loadingCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
  },
  privacyNote: {
    textAlign: 'center',
  },
  publishedIcon: {
    color: colors.white,
  },
  publishedMark: {
    alignItems: 'center',
    backgroundColor: colors.plum,
    borderRadius: radii.pill,
    height: 56,
    justifyContent: 'center',
    marginBottom: spacing.md,
    width: 56,
  },
  supportingText: {
    color: colors.muted,
  },
});

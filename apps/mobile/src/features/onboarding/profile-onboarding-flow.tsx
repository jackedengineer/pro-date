import { useState } from 'react';

import type { CurrentUser } from '../../api/current-user';
import type { ProfileCheckpoint } from '../../api/profile';
import type { ProfileActions } from '../../auth/use-profile-actions';
import { BirthdayScreen } from './birthday-screen';
import { DisplayNameScreen } from './display-name-screen';
import { HeightScreen } from './height-screen';
import { IdentityScreen } from './identity-screen';
import { LocationScreen } from './location-screen';
import { PreferencesScreen } from './preferences-screen';
import { ProfileOnboardingIntroScreen } from './profile-onboarding-intro-screen';
import { ProfilePhotosScreen } from './profile-photos-screen';
import { ProfilePromptsScreen } from './profile-prompts-screen';
import { ProfileReviewScreen } from './profile-review-screen';

export interface ProfileOnboardingFlowProps extends ProfileActions {
  onDiscover?: (() => void) | undefined;
  /** Where setup resumes. Omitted when a single step is opened for editing. */
  initialUser?: CurrentUser;
  /** Opens one step on its own, pre-filled, and reports when the member is finished with it. */
  edit?: { step: EditableStep; profile: ProfileCheckpoint; onDone: () => void };
}

/** The steps in the order setup asks for them. */
export const EDITABLE_STEPS = [
  'name',
  'birthday',
  'identity',
  'preferences',
  'location',
  'height',
  'photos',
  'prompts',
] as const;
const ALL_STEPS = ['intro', ...EDITABLE_STEPS, 'review'] as const;
export type EditableStep = (typeof EDITABLE_STEPS)[number];
type VisibleStep = (typeof ALL_STEPS)[number];

const checkpointSteps: Record<CurrentUser['onboardingStep'], VisibleStep> = {
  BIRTHDAY: 'birthday',
  COMPLETE: 'review',
  DETAILS: 'height',
  IDENTITY: 'identity',
  LOCATION: 'location',
  NAME: 'name',
  PHOTOS: 'photos',
  PREFERENCES: 'preferences',
  PROMPTS: 'prompts',
  REVIEW: 'review',
};

function getInitialVisibleStep(user: CurrentUser | undefined): VisibleStep {
  return user === undefined || user.onboardingStatus === 'NOT_STARTED'
    ? 'intro'
    : checkpointSteps[user.onboardingStep];
}

export function ProfileOnboardingFlow({
  onDiscover,
  initialUser,
  edit,
  ...actions
}: ProfileOnboardingFlowProps) {
  const [profile, setProfile] = useState<ProfileCheckpoint | undefined>(edit?.profile);
  const [isEditing, setIsEditing] = useState(edit !== undefined);
  const [visibleStep, setVisibleStep] = useState<VisibleStep>(
    () => edit?.step ?? getInitialVisibleStep(initialUser),
  );

  /** Moves through setup, or returns to wherever this step was opened for editing. */
  const leaveStep = (direction: -1 | 1) => {
    if (edit !== undefined) {
      edit.onDone();
      return;
    }

    setIsEditing(false);
    setVisibleStep(isEditing ? 'review' : ALL_STEPS[ALL_STEPS.indexOf(visibleStep) + direction]!);
  };
  const saveWith =
    <T,>(save: (value: T) => Promise<ProfileCheckpoint>) =>
    async (value: T) => {
      setProfile(await save(value));
      leaveStep(1);
    };
  // After an app restart the earlier answers are not loaded, so there is nothing to go back to.
  const backWhen = (isPreviousStepLoaded: boolean) =>
    isEditing || isPreviousStepLoaded ? () => leaveStep(-1) : undefined;

  switch (visibleStep) {
    case 'intro':
      return <ProfileOnboardingIntroScreen onContinue={() => leaveStep(1)} />;
    case 'name':
      return (
        <DisplayNameScreen
          initialValue={profile?.displayName ?? undefined}
          onBack={() => leaveStep(-1)}
          onSave={saveWith(actions.saveDisplayName)}
        />
      );
    case 'birthday':
      return (
        <BirthdayScreen
          initialValue={profile?.birthDate ?? undefined}
          onBack={backWhen(profile?.displayName != null)}
          onSave={saveWith(actions.saveBirthDate)}
        />
      );
    case 'identity':
      return (
        <IdentityScreen
          initialValue={
            profile?.genderIdentity == null || profile.pronouns == null
              ? undefined
              : {
                  arePronounsVisible: profile.arePronounsVisible,
                  genderIdentity: profile.genderIdentity,
                  isGenderVisible: profile.isGenderVisible,
                  pronouns: profile.pronouns,
                }
          }
          onBack={backWhen(profile?.birthDate != null)}
          onSave={saveWith(actions.saveIdentity)}
        />
      );
    case 'preferences':
      return (
        <PreferencesScreen
          initialValue={
            profile?.relationshipIntent == null || profile.interestedIn.length === 0
              ? undefined
              : {
                  interestedIn: profile.interestedIn,
                  relationshipIntent: profile.relationshipIntent,
                }
          }
          onBack={backWhen(profile?.genderIdentity != null)}
          onSave={saveWith(actions.savePreferences)}
        />
      );
    case 'location':
      return (
        <LocationScreen
          captureLocation={actions.captureLocation}
          onBack={backWhen(profile?.relationshipIntent != null)}
          onSave={saveWith(actions.saveLocation)}
        />
      );
    case 'height':
      return (
        <HeightScreen
          initialValue={
            profile?.heightCm == null
              ? undefined
              : { centimeters: profile.heightCm, isVisible: profile.isHeightVisible }
          }
          onBack={backWhen(profile?.hasLocation === true)}
          onSave={saveWith(actions.saveHeight)}
        />
      );
    case 'photos':
      return (
        <ProfilePhotosScreen
          completePhotos={async (photoIds) => {
            await actions.completePhotos(photoIds);
            leaveStep(1);
          }}
          loadPhotos={actions.loadPhotos}
          onBack={backWhen(profile?.heightCm != null)}
          pickPhoto={actions.pickPhoto}
          removePhoto={actions.removePhoto}
          uploadPhoto={actions.uploadPhoto}
        />
      );
    case 'prompts':
      return (
        <ProfilePromptsScreen
          completePrompts={async (prompts) => {
            await actions.completePrompts(prompts);
            leaveStep(1);
          }}
          loadPrompts={actions.loadPrompts}
          onBack={() => leaveStep(-1)}
        />
      );
    case 'review':
      return (
        <ProfileReviewScreen
          loadProfileReview={actions.loadProfileReview}
          onDiscover={onDiscover}
          onEdit={(step, reviewProfile) => {
            setProfile(reviewProfile);
            setIsEditing(true);
            setVisibleStep(step);
          }}
          publishProfile={actions.publishProfile}
        />
      );
  }
}

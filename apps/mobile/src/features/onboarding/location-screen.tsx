import type { LocationUpdate } from '@pro-date/contracts';

import { StyleSheet, View } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { ErrorNote } from '../../components/error-note';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { OnboardingStepLayout, StepHeading } from './onboarding-step-layout';
import { useStepSave } from './use-step-save';

interface LocationScreenProps {
  captureLocation: () => Promise<LocationUpdate>;
  onBack?: (() => void) | undefined;
  onSave: (location: LocationUpdate) => Promise<void>;
}

export function LocationScreen({ captureLocation, onBack, onSave }: LocationScreenProps) {
  const { errorMessage, isSaving, save } = useStepSave('Couldn’t save your discovery area.');

  return (
    <OnboardingStepLayout
      current={5}
      footer={
        <>
          <ErrorNote message={errorMessage} />
          <AppText style={styles.syncText} variant="caption">
            Location access only while using the app
          </AppText>
          <AppButton
            accessibilityLabel={isSaving ? 'Finding your location' : 'Use my location'}
            disabled={isSaving}
            label={isSaving ? 'Locating…' : 'Use my location'}
            loading={isSaving}
            onPress={() => void save(async () => onSave(await captureLocation()))}
          />
        </>
      }
      onBack={isSaving ? undefined : onBack}
    >
      <StepHeading eyebrow="Discovery radius" title="Set your discovery area.">
        Find people nearby. Your exact location is never shown on your profile.
      </StepHeading>

      <View style={styles.privacyCard}>
        <PrivacyRow
          copy="A location point used for distance and discovery."
          label="Stored privately"
        />
        <View style={styles.divider} />
        <PrivacyRow
          copy="Your city or region—never your exact coordinates."
          label="Shown publicly"
        />
      </View>
    </OnboardingStepLayout>
  );
}

function PrivacyRow({ copy, label }: { copy: string; label: string }) {
  return (
    <View style={styles.privacyRow}>
      <AppText style={styles.privacyLabel} variant="caption">
        {label}
      </AppText>
      <AppText style={styles.privacyCopy}>{copy}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    backgroundColor: colors.border,
    height: 1,
  },
  privacyCard: {
    backgroundColor: colors.plumSoft,
    borderRadius: radii.md,
    gap: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  privacyCopy: {
    color: colors.muted,
  },
  privacyLabel: {
    color: colors.ink,
    fontFamily: typography.family.medium,
  },
  privacyRow: {
    gap: spacing.xs,
  },
  syncText: {
    color: colors.muted,
    textAlign: 'center',
  },
});

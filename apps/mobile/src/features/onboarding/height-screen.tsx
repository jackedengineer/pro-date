import { Host, Picker } from '@expo/ui';
import type { HeightUpdate } from '@pro-date/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { OnboardingStepLayout, StepHeading } from './onboarding-step-layout';
import { ProfileStepFooter } from './profile-step-footer';
import { useStepSave } from './use-step-save';
import { VisibilityRow } from './visibility-row';

const minimumHeightCm = 120;
const maximumHeightCm = 230;
const heightOptions = Array.from(
  { length: maximumHeightCm - minimumHeightCm + 1 },
  (_, index) => minimumHeightCm + index,
);

interface HeightScreenProps {
  initialValue?: HeightUpdate | undefined;
  onBack?: (() => void) | undefined;
  onSave: (height: HeightUpdate) => Promise<void>;
}

export function formatHeight(centimeters: number): string {
  const totalInches = Math.round(centimeters / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;

  return `${centimeters} cm · ${feet}′ ${inches}″`;
}

export function HeightScreen({ initialValue, onBack, onSave }: HeightScreenProps) {
  const [centimeters, setCentimeters] = useState(initialValue?.centimeters ?? 170);
  const [isVisible, setIsVisible] = useState(initialValue?.isVisible ?? true);
  const { errorMessage, isSaving, save } = useStepSave('Couldn’t save your height.');

  return (
    <OnboardingStepLayout
      current={6}
      footer={
        <ProfileStepFooter
          accessibilityLabel="Save height and continue"
          errorMessage={errorMessage}
          isSaving={isSaving}
          onPress={() => void save(() => onSave({ centimeters, isVisible }))}
        />
      }
      onBack={isSaving ? undefined : onBack}
    >
      <StepHeading eyebrow="The details" title="Add your height.">
        One more detail about you. Choose whether it appears on your profile below.
      </StepHeading>

      <View style={styles.pickerCard}>
        <AppText style={styles.heightValue} variant="title">
          {formatHeight(centimeters)}
        </AppText>
        <Host style={styles.pickerHost}>
          <Picker
            appearance="wheel"
            enabled={!isSaving}
            onValueChange={setCentimeters}
            selectedValue={centimeters}
            testID="height-picker"
          >
            {heightOptions.map((height) => (
              <Picker.Item key={height} label={formatHeight(height)} value={height} />
            ))}
          </Picker>
        </Host>
      </View>

      <VisibilityRow
        disabled={isSaving}
        label="Show my height on my profile"
        onValueChange={setIsVisible}
        value={isVisible}
      >
        <View style={styles.visibilityCopy}>
          <AppText style={styles.visibilityLabel}>Show height on my profile</AppText>
          <AppText style={styles.visibilityDescription} variant="caption">
            You can keep it private and still continue.
          </AppText>
        </View>
      </VisibilityRow>
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  heightValue: {
    textAlign: 'center',
  },
  pickerCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    marginTop: spacing.md,
    overflow: 'hidden',
    paddingTop: spacing.md,
  },
  pickerHost: {
    height: 184,
    width: '100%',
  },
  visibilityCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  visibilityDescription: {
    color: colors.muted,
  },
  visibilityLabel: {
    fontFamily: typography.family.medium,
  },
});

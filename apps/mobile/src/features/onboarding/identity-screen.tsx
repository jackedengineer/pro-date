import type { IdentityUpdate } from '@pro-date/contracts';
import { useState } from 'react';
import { StyleSheet, type TextInputProps } from 'react-native';

import { AppText } from '../../components/app-text';
import { TextField } from '../../components/text-field';
import { colors, typography } from '../../theme/tokens';
import { OnboardingStepLayout, StepHeading } from './onboarding-step-layout';
import { ProfileStepFooter } from './profile-step-footer';
import { ChoiceSection, SelectionControl } from './selection-control';
import { useStepSave } from './use-step-save';
import { VisibilityRow } from './visibility-row';

const genderOptions = ['Woman', 'Man', 'Non-binary', 'Genderfluid', 'Agender', 'Questioning'];
const pronounOptions = ['she/her', 'he/him', 'they/them', 'she/they', 'he/they', 'ask me'];

interface IdentityScreenProps {
  initialValue?: IdentityUpdate | undefined;
  onBack?: (() => void) | undefined;
  onSave: (identity: IdentityUpdate) => Promise<void>;
}

export function IdentityScreen({ initialValue, onBack, onSave }: IdentityScreenProps) {
  const [genderIdentity, setGenderIdentity] = useState(initialValue?.genderIdentity ?? '');
  const [pronouns, setPronouns] = useState(initialValue?.pronouns ?? '');
  const [isGenderVisible, setIsGenderVisible] = useState(initialValue?.isGenderVisible ?? true);
  const [arePronounsVisible, setArePronounsVisible] = useState(
    initialValue?.arePronounsVisible ?? true,
  );
  const { errorMessage, isSaving, save } = useStepSave('Couldn’t save these details.');
  const identity = {
    arePronounsVisible,
    genderIdentity: genderIdentity.trim(),
    isGenderVisible,
    pronouns: pronouns.trim(),
  };

  return (
    <OnboardingStepLayout
      current={3}
      footer={
        <ProfileStepFooter
          accessibilityLabel="Save identity and continue"
          disabled={identity.genderIdentity.length < 2 || identity.pronouns.length < 2}
          errorMessage={errorMessage}
          isSaving={isSaving}
          onPress={() => void save(() => onSave(identity))}
        />
      }
      onBack={isSaving ? undefined : onBack}
    >
      <StepHeading eyebrow="Identity, your way" title="How do you identify?">
        Choose the language that feels right. These answers can be changed later.
      </StepHeading>

      <SelfDescribedChoice
        disabled={isSaving}
        field={{
          accessibilityLabel: 'Describe your gender identity',
          autoCapitalize: 'sentences',
          maxLength: 40,
          placeholder: 'Use your own words',
        }}
        label="Gender identity"
        onChange={setGenderIdentity}
        options={genderOptions}
        otherLabel="Self-describe"
        value={genderIdentity}
      />
      <VisibilityRow
        disabled={isSaving}
        label="Show my gender on my profile"
        onValueChange={setIsGenderVisible}
        style={styles.visibilityRow}
        value={isGenderVisible}
      >
        <AppText style={styles.visibilityLabel}>Show my gender on my profile</AppText>
      </VisibilityRow>

      <SelfDescribedChoice
        disabled={isSaving}
        field={{
          accessibilityLabel: 'Describe your pronouns',
          autoCapitalize: 'none',
          maxLength: 30,
          placeholder: 'xe/xem',
        }}
        label="Pronouns"
        onChange={setPronouns}
        options={pronounOptions}
        otherLabel="Self-describe pronouns"
        value={pronouns}
      />
      <VisibilityRow
        disabled={isSaving}
        label="Show my pronouns on my profile"
        onValueChange={setArePronounsVisible}
        style={styles.visibilityRow}
        value={arePronounsVisible}
      >
        <AppText style={styles.visibilityLabel}>Show my pronouns on my profile</AppText>
      </VisibilityRow>
    </OnboardingStepLayout>
  );
}

interface SelfDescribedChoiceProps {
  disabled: boolean;
  field: TextInputProps;
  label: string;
  onChange: (value: string) => void;
  options: string[];
  otherLabel: string;
  value: string;
}

/** A list of common answers, plus a field for the member's own words. */
function SelfDescribedChoice({
  disabled,
  field,
  label,
  onChange,
  options,
  otherLabel,
  value,
}: SelfDescribedChoiceProps) {
  const [isCustom, setIsCustom] = useState(value !== '' && !options.includes(value));

  return (
    <ChoiceSection label={label}>
      {options.map((option) => (
        <SelectionControl
          disabled={disabled}
          key={option}
          label={option}
          mode="single"
          onPress={() => {
            onChange(option);
            setIsCustom(false);
          }}
          selected={!isCustom && value === option}
        />
      ))}
      <SelectionControl
        disabled={disabled}
        label={otherLabel}
        mode="single"
        onPress={() => {
          onChange(isCustom ? value : '');
          setIsCustom(true);
        }}
        selected={isCustom}
      />
      {isCustom ? (
        <TextField
          {...field}
          editable={!disabled}
          onChangeText={onChange}
          selectionColor={colors.coral}
          style={styles.customInput}
          value={value}
        />
      ) : null}
    </ChoiceSection>
  );
}

const styles = StyleSheet.create({
  customInput: { borderColor: colors.plum, fontFamily: typography.family.body, fontSize: 16 },
  visibilityLabel: { flex: 1 },
  visibilityRow: { minHeight: 64 },
});

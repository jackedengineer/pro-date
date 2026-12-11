import type { InterestedInValue, PreferencesUpdate, RelationshipIntent } from '@pro-date/contracts';
import { useState } from 'react';

import { OnboardingStepLayout, StepHeading } from './onboarding-step-layout';
import { ProfileStepFooter } from './profile-step-footer';
import { ChoiceSection, SelectionControl } from './selection-control';
import { useStepSave } from './use-step-save';

const audienceOptions: readonly { label: string; value: InterestedInValue }[] = [
  { label: 'Women', value: 'WOMEN' },
  { label: 'Men', value: 'MEN' },
  { label: 'Non-binary people', value: 'NON_BINARY_PEOPLE' },
];

const intentOptions: readonly {
  description: string;
  label: string;
  value: RelationshipIntent;
}[] = [
  { description: 'A committed relationship', label: 'Long-term relationship', value: 'LONG_TERM' },
  {
    description: 'Long-term is the goal, but no forced roadmap',
    label: 'Long-term, open to short',
    value: 'LONG_TERM_OPEN_TO_SHORT',
  },
  {
    description: 'Keeping it light, open if it grows',
    label: 'Short-term, open to long',
    value: 'SHORT_TERM_OPEN_TO_LONG',
  },
  { description: 'Something casual and clear', label: 'Short-term', value: 'SHORT_TERM' },
  {
    description: 'Exploring without pretending to know yet',
    label: 'Figuring it out',
    value: 'FIGURING_IT_OUT',
  },
  { description: 'Connection without dating pressure', label: 'Friendship', value: 'FRIENDSHIP' },
];

interface PreferencesScreenProps {
  initialValue?: PreferencesUpdate | undefined;
  onBack?: (() => void) | undefined;
  onSave: (preferences: PreferencesUpdate) => Promise<void>;
}

export function PreferencesScreen({ initialValue, onBack, onSave }: PreferencesScreenProps) {
  const [interestedIn, setInterestedIn] = useState<InterestedInValue[]>(
    initialValue?.interestedIn ?? [],
  );
  const [relationshipIntent, setRelationshipIntent] = useState(initialValue?.relationshipIntent);
  const { errorMessage, isSaving, save } = useStepSave('Couldn’t save your preferences.');
  const allSelected = interestedIn.length === audienceOptions.length;

  const toggleAudience = (value: InterestedInValue) => {
    setInterestedIn((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : audienceOptions
            .map((option) => option.value)
            .filter((option) => current.includes(option) || option === value),
    );
  };

  return (
    <OnboardingStepLayout
      current={4}
      footer={
        <ProfileStepFooter
          accessibilityLabel="Save preferences and continue"
          disabled={interestedIn.length === 0 || relationshipIntent === undefined}
          errorMessage={errorMessage}
          isSaving={isSaving}
          onPress={() => {
            if (interestedIn.length > 0 && relationshipIntent !== undefined)
              void save(() => onSave({ interestedIn, relationshipIntent }));
          }}
        />
      }
      onBack={isSaving ? undefined : onBack}
    >
      <StepHeading eyebrow="Discovery config" title="Who should make your queue?">
        Choose who you want to date and the kind of connection you want right now.
      </StepHeading>

      <ChoiceSection label="Interested in">
        <SelectionControl
          disabled={isSaving}
          label="Everyone"
          mode="multiple"
          onPress={() =>
            setInterestedIn(allSelected ? [] : audienceOptions.map((option) => option.value))
          }
          selected={allSelected}
        />
        {audienceOptions.map((option) => (
          <SelectionControl
            disabled={isSaving}
            key={option.value}
            label={option.label}
            mode="multiple"
            onPress={() => toggleAudience(option.value)}
            selected={interestedIn.includes(option.value)}
          />
        ))}
      </ChoiceSection>

      <ChoiceSection label="Looking for">
        {intentOptions.map((option) => (
          <SelectionControl
            description={option.description}
            disabled={isSaving}
            key={option.value}
            label={option.label}
            mode="single"
            onPress={() => setRelationshipIntent(option.value)}
            selected={relationshipIntent === option.value}
          />
        ))}
      </ChoiceSection>
    </OnboardingStepLayout>
  );
}

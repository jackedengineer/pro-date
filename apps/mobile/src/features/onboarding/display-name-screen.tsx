import { displayNameSchema } from '@pro-date/contracts';
import { useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { ErrorNote } from '../../components/error-note';
import { FormScrollView } from '../../components/form-scroll-view';
import { Screen } from '../../components/screen';
import { colors } from '../../theme/tokens';
import { styles } from './display-name-screen.styles';
import { StepHeader } from './onboarding-step-layout';
import { ProfileStepFooter } from './profile-step-footer';
import { useStepSave } from './use-step-save';

interface DisplayNameScreenProps {
  initialValue?: string | undefined;
  onBack: () => void;
  onSave: (displayName: string) => Promise<void>;
}

export function DisplayNameScreen({ initialValue, onBack, onSave }: DisplayNameScreenProps) {
  const [displayName, setDisplayName] = useState(initialValue ?? '');
  const [isFocused, setIsFocused] = useState(false);
  const { errorMessage, isSaving, save, setErrorMessage } = useStepSave(
    'Couldn’t save your profile. Try again.',
  );

  const submit = () => {
    if (isSaving) return;
    const result = displayNameSchema.safeParse(displayName);

    if (!result.success) {
      setErrorMessage('Your name must be between 2 and 40 characters.');
      return;
    }

    Keyboard.dismiss();
    void save(() => onSave(result.data));
  };

  return (
    <Screen style={styles.screen}>
      <FormScrollView
        footer={
          <ProfileStepFooter
            accessibilityLabel="Save and continue"
            disabled={displayName.trim().length === 0}
            isSaving={isSaving}
            onPress={submit}
            savingLabel="Saving name"
          />
        }
      >
        <StepHeader
          backLabel="Back to profile introduction"
          current={1}
          disabled={isSaving}
          onBack={onBack}
        />

        <View style={styles.content}>
          <AppText variant="eyebrow">The basics</AppText>
          <AppText variant="display">What should we call you?</AppText>
          <AppText style={styles.supportingText}>
            First name or chosen name—whatever feels most you.
          </AppText>

          <View style={styles.fieldGroup}>
            <AppText style={styles.fieldLabel} variant="caption">
              First name or chosen name
            </AppText>
            <TextInput
              accessibilityHint="This name will be shown on your profile"
              accessibilityLabel="First name or chosen name"
              autoCapitalize="words"
              autoCorrect={false}
              autoFocus
              editable={!isSaving}
              maxLength={40}
              onBlur={() => setIsFocused(false)}
              onChangeText={(value) => {
                setDisplayName(value);
                setErrorMessage(null);
              }}
              onFocus={() => setIsFocused(true)}
              onSubmitEditing={submit}
              placeholder="Ada"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              selectionColor={colors.plum}
              style={[styles.input, isFocused && styles.inputFocused]}
              submitBehavior="blurAndSubmit"
              textContentType="name"
              value={displayName}
            />
            <View style={styles.fieldMeta}>
              <AppText style={{ flex: 1 }} variant="caption">
                Shown on your profile
              </AppText>
              <AppText style={styles.characterCount} variant="caption">
                {displayName.length}/40
              </AppText>
            </View>
            <ErrorNote message={errorMessage} />
          </View>
        </View>
      </FormScrollView>
    </Screen>
  );
}

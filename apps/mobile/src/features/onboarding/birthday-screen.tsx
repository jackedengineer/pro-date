import { DateTimePicker as ExpoDateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { ErrorNote } from '../../components/error-note';
import { Screen } from '../../components/screen';
import { colors } from '../../theme/tokens';
import { styles } from './birthday-screen.styles';
import { StepHeader } from './onboarding-step-layout';
import { ProfileStepFooter } from './profile-step-footer';
import { useStepSave } from './use-step-save';

interface BirthdayScreenProps {
  initialValue?: string | undefined;
  onBack?: (() => void) | undefined;
  onSave: (birthDate: string) => Promise<void>;
  today?: Date;
}

function subtractCalendarYears(date: Date, years: number): Date {
  const targetYear = date.getFullYear() - years;
  const lastDayOfTargetMonth = new Date(targetYear, date.getMonth() + 1, 0).getDate();

  return new Date(
    targetYear,
    date.getMonth(),
    Math.min(date.getDate(), lastDayOfTargetMonth),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

export function getLatestEligibleBirthDate(today: Date): Date {
  return subtractCalendarYears(today, 18);
}

export function toCalendarDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function fromCalendarDate(calendarDate: string): Date {
  const [year, month, day] = calendarDate.split('-').map(Number);

  return new Date(year ?? 1900, (month ?? 1) - 1, day ?? 1);
}

export function BirthdayScreen({
  initialValue,
  onBack,
  onSave,
  today = new Date(),
}: BirthdayScreenProps) {
  const [birthDate, setBirthDate] = useState(() =>
    initialValue === undefined ? subtractCalendarYears(today, 25) : fromCalendarDate(initialValue),
  );
  const [hasSelectedDate, setHasSelectedDate] = useState(initialValue !== undefined);
  const [isPickerVisible, setIsPickerVisible] = useState(Platform.OS === 'ios');
  const { errorMessage, isSaving, save, setErrorMessage, setIsSaving } = useStepSave(
    'Couldn’t save your birthday. Try again.',
  );
  const formattedBirthDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(
    birthDate,
  );

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <StepHeader backLabel="Back to name" current={2} disabled={isSaving} onBack={onBack} />

        <View style={styles.content}>
          <AppText variant="eyebrow">The basics</AppText>
          <AppText variant="display">One quick age check.</AppText>
          <AppText style={styles.supportingText}>You need to be 18 or older to use Merge.</AppText>

          <View style={styles.privacyCard}>
            <AppText style={styles.privacyTitle} variant="caption">
              Private field
            </AppText>
            <AppText>
              Your full birthday stays private. Only your age appears on your profile.
            </AppText>
          </View>

          <View style={styles.dateCard}>
            <AppText variant="caption">Your birthday</AppText>
            <AppText
              accessibilityLabel={`Selected birthday ${formattedBirthDate}`}
              style={styles.dateValue}
              variant="title"
            >
              {formattedBirthDate}
            </AppText>

            {Platform.OS === 'ios' || isPickerVisible ? (
              <ExpoDateTimePicker
                accentColor={colors.plum}
                display={Platform.OS === 'ios' ? 'compact' : 'default'}
                maximumDate={getLatestEligibleBirthDate(today)}
                minimumDate={new Date(1900, 0, 1)}
                mode="date"
                negativeButton={{ label: 'Cancel' }}
                onDismiss={() => setIsPickerVisible(false)}
                onValueChange={(_, selectedDate) => {
                  setBirthDate(selectedDate);
                  setErrorMessage(null);
                  setHasSelectedDate(true);

                  if (Platform.OS !== 'ios') {
                    setIsPickerVisible(false);
                  }
                }}
                positiveButton={{ label: 'Use date' }}
                presentation={Platform.OS === 'android' ? 'dialog' : 'inline'}
                style={styles.picker}
                testID="birthday-picker"
                themeVariant="light"
                value={birthDate}
              />
            ) : (
              <Pressable
                accessibilityLabel="Choose birthday"
                accessibilityRole="button"
                onPress={() => setIsPickerVisible(true)}
                style={({ pressed }) => [
                  styles.pickerButton,
                  pressed && styles.pickerButtonPressed,
                ]}
              >
                <AppText style={styles.pickerButtonText} variant="button">
                  Pick a date
                </AppText>
              </Pressable>
            )}
          </View>

          <ErrorNote message={errorMessage} />
        </View>

        <View style={styles.footer}>
          <ProfileStepFooter
            accessibilityLabel="Save birthday and continue"
            disabled={!hasSelectedDate}
            isSaving={isSaving}
            onPress={() =>
              void save(async () => {
                await onSave(toCalendarDate(birthDate));
                setIsSaving(false);
              })
            }
            savingLabel="Saving birthday"
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

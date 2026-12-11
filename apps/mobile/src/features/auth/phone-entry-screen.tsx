import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { IdentifierEntryScreen, type IdentifierEntryProps } from './identifier-entry-screen';

function toIndianE164(value: string): string | null {
  const phoneNumber = parsePhoneNumberFromString(value, 'IN');

  return phoneNumber?.country === 'IN' && phoneNumber.isValid() ? phoneNumber.number : null;
}

export function PhoneEntryScreen(props: IdentifierEntryProps) {
  return (
    <IdentifierEntryScreen
      {...props}
      fieldLabel="Phone number"
      note="Standard messaging rates may apply."
      parse={toIndianE164}
      renderField={(field) => (
        <View style={styles.phoneField}>
          <View style={styles.countryCode}>
            <AppText variant="button">+91</AppText>
          </View>
          <TextInput
            {...field}
            accessibilityHint="Enter a ten digit Indian mobile number"
            autoComplete="tel"
            keyboardType="phone-pad"
            maxLength={16}
            placeholder="98765 43210"
            style={styles.input}
            textContentType="telephoneNumber"
          />
        </View>
      )}
      supportingText="We’ll text you a one-time code. Your number is never shown on your profile."
      switchLabel="Use email instead"
      title="What’s your number?"
    />
  );
}

const styles = StyleSheet.create({
  countryCode: {
    borderRightColor: colors.border,
    borderRightWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  input: {
    color: colors.ink,
    flex: 1,
    fontFamily: typography.family.medium,
    fontSize: 18,
    paddingHorizontal: spacing.md,
    paddingVertical: 0,
  },
  phoneField: {
    backgroundColor: colors.surface,
    borderColor: colors.fieldBorder,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 60,
  },
});

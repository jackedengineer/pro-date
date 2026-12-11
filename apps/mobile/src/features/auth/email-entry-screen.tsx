import { StyleSheet } from 'react-native';

import { TextField } from '../../components/text-field';
import { typography } from '../../theme/tokens';
import { isValidEmailAddress, normalizeEmailAddress } from './auth-identifiers';
import { IdentifierEntryScreen, type IdentifierEntryProps } from './identifier-entry-screen';

function toEmailAddress(value: string): string | null {
  const emailAddress = normalizeEmailAddress(value);

  return isValidEmailAddress(emailAddress) ? emailAddress : null;
}

export function EmailEntryScreen(props: IdentifierEntryProps) {
  return (
    <IdentifierEntryScreen
      {...props}
      fieldLabel="Email address"
      note="No password needed."
      parse={toEmailAddress}
      renderField={(field) => (
        <TextField
          {...field}
          accessibilityHint="Enter the email address you want to use for Merge"
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          keyboardType="email-address"
          placeholder="you@example.com"
          style={styles.input}
          textContentType="emailAddress"
        />
      )}
      supportingText="We’ll email you a one-time code. Your email is never shown on your profile."
      switchLabel="Use phone instead"
      title="What’s your email?"
    />
  );
}

const styles = StyleSheet.create({
  input: {
    fontFamily: typography.family.medium,
    fontSize: 18,
    minHeight: 60,
    paddingVertical: 0,
  },
});

import { StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '../theme/tokens';
import { AppText } from './app-text';

/** Announces why a form action failed; renders nothing while there is no error. */
export function ErrorNote({ message }: { message: string | null }) {
  return message === null ? null : (
    <View accessible accessibilityRole="alert" style={styles.note}>
      <AppText style={styles.text}>{message}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { backgroundColor: colors.dangerSoft, borderRadius: radii.sm, padding: spacing.md },
  text: { color: colors.danger },
});

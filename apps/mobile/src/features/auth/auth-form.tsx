import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '../../components/app-text';
import { BackIcon } from '../../components/back-icon';
import { FormScrollView } from '../../components/form-scroll-view';
import { IconButton } from '../../components/icon-button';
import { Screen } from '../../components/screen';
import { spacing } from '../../theme/tokens';

interface AuthFormProps extends PropsWithChildren {
  backLabel?: string;
  eyebrow: string;
  footer: ReactNode;
  onBack: () => void;
  title: string;
}

/** The frame every sign-in step shares: back button, heading, fields and a pinned footer. */
export function AuthForm({
  backLabel = 'Go back',
  children,
  eyebrow,
  footer,
  onBack,
  title,
}: AuthFormProps) {
  return (
    <Screen style={styles.screen}>
      <FormScrollView footer={footer}>
        <IconButton label={backLabel} icon={BackIcon} onPress={onBack} style={styles.back} />
        <View style={styles.content}>
          <AppText variant="eyebrow">{eyebrow}</AppText>
          <AppText variant="display">{title}</AppText>
          {children}
        </View>
      </FormScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { alignSelf: 'flex-start' },
  content: { gap: spacing.md, marginTop: spacing.sm },
  screen: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
});

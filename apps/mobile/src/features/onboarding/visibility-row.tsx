import type { PropsWithChildren } from 'react';
import { StyleSheet, Switch, View, type ViewStyle } from 'react-native';

import { colors, radii, spacing } from '../../theme/tokens';

interface VisibilityRowProps extends PropsWithChildren {
  disabled: boolean;
  label: string;
  onValueChange: (value: boolean) => void;
  style?: ViewStyle;
  value: boolean;
}

/** Lets the member keep a saved detail off their profile. */
export function VisibilityRow({
  children,
  disabled,
  label,
  onValueChange,
  style,
  value,
}: VisibilityRowProps) {
  return (
    <View style={[styles.row, style]}>
      {children}
      <Switch
        accessibilityLabel={label}
        disabled={disabled}
        onValueChange={onValueChange}
        style={styles.switch}
        thumbColor={colors.surface}
        trackColor={{ false: colors.border, true: colors.plum }}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    backgroundColor: colors.plumSoft,
    borderRadius: radii.md,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  switch: { alignSelf: 'center', flexShrink: 0 },
});

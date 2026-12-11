import { StyleSheet } from 'react-native';

import { colors, radii, spacing, typography } from '../../theme/tokens';

export const styles = StyleSheet.create({
  characterCount: {
    fontVariant: ['tabular-nums'],
  },
  content: {
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  fieldGroup: {
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  fieldLabel: {
    color: colors.ink,
    fontFamily: typography.family.medium,
  },
  fieldMeta: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.fieldBorder,
    borderRadius: radii.md,
    borderWidth: 1,
    color: colors.ink,
    fontFamily: typography.family.medium,
    fontSize: 20,
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: 0,
  },
  inputFocused: {
    borderColor: colors.plum,
  },
  screen: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  supportingText: {
    color: colors.muted,
    maxWidth: 340,
  },
});

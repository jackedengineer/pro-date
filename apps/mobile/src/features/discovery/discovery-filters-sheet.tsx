import { DISCOVERY_RADIUS_OPTIONS_KM, discoveryQuerySchema } from '@pro-date/contracts';
import { useState, type ComponentProps } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import { TextField } from '../../components/text-field';

import type { DiscoveryFilters } from '../../api/discovery';
import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { colors, radii, spacing } from '../../theme/tokens';
import { DiscoverySheet } from './discovery-sheet';
import { ErrorNotice, QuietButton } from './discovery-shared';

export function DiscoveryFiltersSheet({
  filters,
  onClose,
  onApply,
}: {
  filters: DiscoveryFilters;
  onClose: () => void;
  onApply: (filters: DiscoveryFilters) => void;
}) {
  const [radiusKm, setRadiusKm] = useState(filters.radiusKm);
  const [minAge, setMinAge] = useState(filters.minAge.toString());
  const [maxAge, setMaxAge] = useState(filters.maxAge.toString());
  const [error, setError] = useState<string | null>(null);
  return (
    <DiscoverySheet title="Your discovery preferences" onClose={onClose}>
      <AppText variant="title">Find your kind of people.</AppText>
      <AppText>
        Your dating preferences apply in both directions. Your exact location stays private.
      </AppText>
      <AppText variant="button">Maximum distance</AppText>
      <View style={styles.radii}>
        {DISCOVERY_RADIUS_OPTIONS_KM.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={`${value} km`}
            accessibilityState={{ checked: radiusKm === value }}
            onPress={() => setRadiusKm(value)}
            style={({ pressed }) => [
              styles.radius,
              (pressed || radiusKm === value) && styles.selected,
            ]}
          >
            {radiusKm === value ? <Check size={16} color={colors.plum} /> : null}
            <AppText variant="button">{value} km</AppText>
          </Pressable>
        ))}
      </View>
      <AppText variant="button">Age range</AppText>
      <View style={styles.ageRow}>
        <AgeField
          caption="From"
          accessibilityLabel="Minimum age"
          value={minAge}
          onChangeText={setMinAge}
        />
        <AgeField
          caption="To"
          accessibilityLabel="Maximum age"
          value={maxAge}
          onChangeText={setMaxAge}
        />
      </View>
      <QuietButton label="Done with age range" onPress={() => Keyboard.dismiss()} />
      <ErrorNotice message={error} />
      <AppButton
        label="Apply preferences"
        onPress={() => {
          const input = discoveryQuerySchema.safeParse({ radiusKm, minAge, maxAge });
          if (!input.success) {
            setError('Choose an age range between 18 and 99, with the lower age first.');
            return;
          }
          Keyboard.dismiss();
          onApply({
            radiusKm: input.data.radiusKm,
            minAge: input.data.minAge,
            maxAge: input.data.maxAge,
          });
        }}
      />
    </DiscoverySheet>
  );
}
function AgeField({ caption, ...input }: ComponentProps<typeof TextField> & { caption: string }) {
  return (
    <View style={styles.ageField}>
      <AppText variant="caption">{caption}</AppText>
      <TextField keyboardType="number-pad" maxLength={2} style={styles.input} {...input} />
    </View>
  );
}
const styles = StyleSheet.create({
  radii: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  selected: { backgroundColor: colors.plumSoft, borderColor: colors.plum },
  radius: {
    minHeight: 48,
    minWidth: 100,
    padding: 12,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageRow: { flexDirection: 'row', gap: spacing.md },
  ageField: { flex: 1, gap: spacing.sm },
  input: { padding: spacing.md, borderRadius: radii.sm, fontSize: 18 },
});

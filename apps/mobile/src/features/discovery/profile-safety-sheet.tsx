import type { DiscoveryProfile, ReportProfile } from '@pro-date/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SelectionControl } from '../onboarding/selection-control';

import type { DiscoveryActions } from '../../api/discovery';
import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { spacing } from '../../theme/tokens';
import { CommentField, ErrorNotice, QuietButton } from './discovery-shared';
import { DiscoverySheet } from './discovery-sheet';
import { useSubmission } from './use-submission';

const reasons: { value: ReportProfile['reason']; label: string }[] = [
  { value: 'HARASSMENT', label: 'Harassment or threatening behavior' },
  { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate photos or content' },
  { value: 'SPAM', label: 'Spam or scam' },
  { value: 'UNDERAGE', label: 'They may be under 18' },
  { value: 'OTHER', label: 'Something else' },
];
export function ProfileSafetySheet({
  profile,
  actions,
  onClose,
  onSaved,
}: {
  profile: Pick<DiscoveryProfile, 'userId' | 'displayName'>;
  actions: DiscoveryActions;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [reason, setReason] = useState<ReportProfile['reason'] | null>(null);
  const [details, setDetails] = useState('');
  const { busy, error, run } = useSubmission('Couldn’t save this. Try again.');
  const block = () =>
    run(async () => {
      await actions.block(profile.userId);
      onSaved('Member blocked. You will no longer see each other.');
    });
  const report = () => {
    if (reason === null) return;
    void run(async () => {
      await actions.report({ userId: profile.userId, reason, details: details.trim() });
      onSaved('Report saved. This member is now blocked.');
    });
  };
  return (
    <DiscoverySheet title="Your safety comes first" onClose={onClose} busy={busy}>
      <AppText variant="title">Block or report {profile.displayName}</AppText>
      <AppText>
        Blocking removes your profiles, requests, and match from each other’s view. Reporting also
        blocks this member.
      </AppText>
      <QuietButton label="Block this member" disabled={busy} onPress={() => void block()} />
      <AppText variant="button">What would you like to report?</AppText>
      <View style={styles.stack}>
        {reasons.map((item) => (
          <SelectionControl
            label={item.label}
            mode="single"
            selected={reason === item.value}
            disabled={busy}
            key={item.value}
            onPress={() => setReason(item.value)}
          />
        ))}
      </View>
      <CommentField
        accessibilityLabel="Report details (optional)"
        editable={!busy}
        value={details}
        onChangeText={setDetails}
        maxLength={1000}
        placeholder="Anything else we should know? (optional)"
      />
      <ErrorNotice message={error} />
      <AppButton
        label={busy ? 'Saving…' : 'Report and block'}
        disabled={busy || reason === null}
        loading={busy}
        variant="danger"
        onPress={report}
      />
    </DiscoverySheet>
  );
}
const styles = StyleSheet.create({ stack: { gap: spacing.sm } });

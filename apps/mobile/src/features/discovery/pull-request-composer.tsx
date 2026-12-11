import type { DiscoveryProfile, PullRequestTarget, SendPullRequest } from '@pro-date/contracts';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '../../components/app-button';
import { AppText } from '../../components/app-text';
import { colors } from '../../theme/tokens';
import { TargetPreview } from './discovery-profile-card';
import { CommentField, ErrorNotice } from './discovery-shared';
import { DiscoverySheet } from './discovery-sheet';
import { useSubmission } from './use-submission';

export function PullRequestComposer({
  profile,
  target,
  onClose,
  onSend,
}: {
  profile: DiscoveryProfile;
  target: PullRequestTarget;
  onClose: () => void;
  onSend: (input: SendPullRequest) => Promise<void>;
}) {
  const [comment, setComment] = useState('');
  const { busy, error, run } = useSubmission('Couldn’t send your pull request. Try again.');
  const send = () =>
    run(() =>
      onSend({
        recipientUserId: profile.userId,
        targetType: target.type,
        targetId: target.id,
        comment: comment.trim(),
      }),
    );
  return (
    <DiscoverySheet title={`A hello for ${profile.displayName}`} onClose={onClose} busy={busy}>
      <AppText variant="title">Start with something specific.</AppText>
      <AppText style={styles.muted}>
        A pull request is a like on this {target.type === 'PHOTO' ? 'photo' : 'prompt'}. Add a
        little context, or let the like speak for itself.
      </AppText>
      <TargetPreview target={target} />
      <AppText variant="button">Opening comment · optional</AppText>
      <CommentField
        accessibilityLabel="Opening comment (optional)"
        editable={!busy}
        value={comment}
        onChangeText={setComment}
        maxLength={280}
        placeholder="What caught your eye?"
      />
      <AppText style={styles.counter} variant="caption">
        {comment.length} / 280
      </AppText>
      <ErrorNotice message={error} />
      <AppButton
        label={busy ? 'Sending…' : 'Send pull request'}
        disabled={busy}
        loading={busy}
        onPress={() => void send()}
      />
    </DiscoverySheet>
  );
}
const styles = StyleSheet.create({
  muted: { color: colors.muted },
  counter: { textAlign: 'right' },
});

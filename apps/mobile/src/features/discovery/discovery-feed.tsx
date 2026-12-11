import type { DiscoveryProfile, PullRequestTarget } from '@pro-date/contracts';
import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import X from 'lucide-react-native/icons/x';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { DiscoveryActions, DiscoveryFilters } from '../../api/discovery';
import { AppText } from '../../components/app-text';
import { PressableScale } from '../../components/pressable-scale';
import { triggerFeedback } from '../../theme/feedback';
import { useReducedMotionPreference } from '../../theme/motion';
import { cardShadow, colors, hairline, radii, spacing } from '../../theme/tokens';
import { DiscoveryProfileCard } from './discovery-profile-card';
import { EmptyState, ErrorNotice, QuietButton, sharedStyles } from './discovery-shared';
import { ProfileSafetySheet } from './profile-safety-sheet';
import { PullRequestComposer } from './pull-request-composer';
import { usePagedCollection } from './use-paged-collection';
import { useSubmission } from './use-submission';

const identifyProfile = (profile: DiscoveryProfile) => profile.userId;
export function DiscoveryFeed({
  actions,
  filters,
  onMerged,
}: {
  actions: DiscoveryActions;
  filters: DiscoveryFilters;
  onMerged: (id: string) => void;
}) {
  const load = useCallback(
    (cursor?: string) => actions.browse(filters, cursor),
    [actions, filters],
  );
  const list = usePagedCollection(load, identifyProfile);
  const profile = list.items[0];
  // Warm the next profile's lead photo so passing does not land on an empty frame.
  const nextPhoto = list.items[1]?.photos[0]?.deliveryUrl;
  useEffect(() => {
    if (nextPhoto !== undefined) void Image.prefetch?.(nextPhoto)?.catch(() => {});
  }, [nextPhoto]);
  const [target, setTarget] = useState<PullRequestTarget | null>(null);
  const [showSafety, setShowSafety] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, setError, run } = useSubmission(
    'Couldn’t move to the next profile. Try again.',
  );
  const reducedMotion = useReducedMotionPreference();
  const advance = async (id: string) => {
    list.remove(id);
    if (list.items.length === 1 && list.hasMore) await list.loadMore();
  };
  const pass = (id: string) =>
    run(async () => {
      setNotice(null);
      await actions.pass(id);
      await advance(id);
    });
  return (
    <View style={styles.feed}>
      <ScrollView
        key={profile?.userId ?? 'empty'}
        contentContainerStyle={[sharedStyles.content, profile !== undefined && styles.clearPass]}
        showsVerticalScrollIndicator={false}
      >
        {notice === null ? null : (
          <AppText accessibilityLiveRegion="polite" variant="caption">
            {notice}
          </AppText>
        )}
        <ErrorNotice message={list.error ?? error} />
        {list.loading ? (
          <View accessibilityRole="progressbar" style={styles.loading}>
            <ActivityIndicator color={colors.plum} />
            <AppText variant="caption">Finding your kind of people…</AppText>
          </View>
        ) : null}
        {profile === undefined ? (
          <>
            {!list.loading && list.error === null ? (
              <EmptyState
                title="You’re all caught up."
                body="No new profiles match these preferences yet. Try a wider distance, or come back when more people have joined."
              />
            ) : null}
            <QuietButton
              label={list.hasMore ? 'Load more profiles' : 'Refresh discovery'}
              disabled={list.loading}
              onPress={() => void (list.hasMore ? list.loadMore() : list.refresh())}
            />
          </>
        ) : (
          // The next profile fades in so the swap is not a hard cut; short, because it is frequent.
          <Animated.View
            style={sharedStyles.stack}
            {...(reducedMotion ? {} : { entering: FadeIn.duration(150) })}
          >
            <DiscoveryProfileCard
              profile={profile}
              onLike={
                list.loading || busy
                  ? undefined
                  : (value) => {
                      setTarget(value);
                      setError(null);
                    }
              }
            />
            <AppText style={styles.hint} variant="caption">
              Like a photo or an answer to send a pull request. A specific like makes the best
              hello.
            </AppText>
            <QuietButton
              label="Report or block"
              onPress={() => setShowSafety(true)}
              disabled={busy}
            />
            {list.error === null && error === null ? null : (
              <QuietButton label="Refresh discovery" onPress={() => void list.refresh()} />
            )}
          </Animated.View>
        )}
      </ScrollView>
      {profile === undefined ? null : (
        // Passing is the most-used action here, so it stays in reach instead of below the fold.
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={busy ? 'Moving on…' : 'Pass · see next profile'}
          accessibilityState={{ disabled: busy || list.loading, busy }}
          disabled={busy || list.loading}
          hitSlop={8}
          onPress={() => void pass(profile.userId)}
          style={[styles.pass, (busy || list.loading) && styles.passDisabled]}
          pressedStyle={styles.passPressed}
        >
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {busy ? (
              <ActivityIndicator color={colors.muted} size="small" />
            ) : (
              <X color={colors.ink} size={26} strokeWidth={1.8} />
            )}
          </View>
        </PressableScale>
      )}
      {target === null || profile === undefined ? null : (
        <PullRequestComposer
          profile={profile}
          target={target}
          onClose={() => setTarget(null)}
          onSend={async (input) => {
            const receipt = await actions.send(input);
            setTarget(null);
            if (receipt.status === 'MERGED' && receipt.matchId !== null) {
              triggerFeedback('success');
              list.remove(profile.userId);
              onMerged(receipt.matchId);
              return;
            }
            triggerFeedback('impact');
            setNotice('Pull request sent. The next move is theirs.');
            await advance(profile.userId);
          }}
        />
      )}
      {!showSafety || profile === undefined ? null : (
        <ProfileSafetySheet
          profile={profile}
          actions={actions}
          onClose={() => setShowSafety(false)}
          onSaved={(message) => {
            setShowSafety(false);
            setNotice(message);
            void advance(profile.userId);
          }}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  feed: { flex: 1 },
  clearPass: { paddingBottom: 112 },
  loading: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  hint: { textAlign: 'center', paddingHorizontal: spacing.md },
  pass: {
    position: 'absolute',
    left: spacing.lg,
    bottom: spacing.md,
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: hairline,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow,
  },
  passPressed: { backgroundColor: colors.sand },
  passDisabled: { opacity: 0.6 },
});

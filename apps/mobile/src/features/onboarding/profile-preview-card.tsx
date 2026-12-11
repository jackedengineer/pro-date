import {
  PROFILE_PROMPT_CATALOGUE,
  type ProfileReview,
  type RelationshipIntent,
} from '@pro-date/contracts';
import { Image } from 'expo-image';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Pencil from 'lucide-react-native/icons/pencil';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { AppText } from '../../components/app-text';
import { useReducedMotionPreference } from '../../theme/motion';
import { colors, hairline, radii, spacing, typography } from '../../theme/tokens';
import type { EditableStep } from './profile-onboarding-flow';

interface ProfilePreviewCardProps {
  onEdit: (step: EditableStep) => void;
  review: ProfileReview;
}

const intentLabels: Record<RelationshipIntent, string> = {
  FIGURING_IT_OUT: 'Figuring it out',
  FRIENDSHIP: 'Friendship',
  LONG_TERM: 'Long-term relationship',
  LONG_TERM_OPEN_TO_SHORT: 'Long-term, open to short',
  SHORT_TERM: 'Short-term relationship',
  SHORT_TERM_OPEN_TO_LONG: 'Short-term, open to long',
};

export function calculateAge(birthDate: string): number {
  const today = new Date();
  const [year, month, day] = birthDate.split('-').map(Number);
  let age = today.getFullYear() - (year ?? today.getFullYear());
  const birthdayHasPassed =
    today.getMonth() + 1 > (month ?? 1) ||
    (today.getMonth() + 1 === (month ?? 1) && today.getDate() >= (day ?? 1));

  if (!birthdayHasPassed) age -= 1;

  return age;
}

interface EditRowProps {
  label: string;
  last?: boolean;
  note?: string | undefined;
  onEdit: (step: EditableStep) => void;
  step: EditableStep;
  value: string;
}

/** One editable fact: what it is, what it says now, and a tap to change it. */
function EditRow({ label, last = false, note, onEdit, step, value }: EditRowProps) {
  return (
    <Pressable
      accessibilityLabel={`Edit ${step}`}
      accessibilityHint={`${label}: ${value}`}
      accessibilityRole="button"
      onPress={() => onEdit(step)}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <AppText variant="caption">{label}</AppText>
        <AppText variant="headline">{value}</AppText>
        {note === undefined ? null : (
          <AppText style={styles.rowNote} variant="caption">
            {note}
          </AppText>
        )}
      </View>
      <ChevronRight color={colors.muted} size={20} strokeWidth={1.8} />
    </Pressable>
  );
}

function EditHint({ style }: { style?: ViewStyle }) {
  return (
    <View style={[styles.editHint, style]}>
      <Pencil size={14} color={colors.plum} />
      <AppText style={styles.editHintText} variant="caption">
        Edit
      </AppText>
    </View>
  );
}

function ProfilePhoto({ label, testID, uri }: { label: string; testID?: string; uri: string }) {
  const reducedMotion = useReducedMotionPreference();
  return (
    <Image
      accessibilityIgnoresInvertColors
      accessibilityLabel={label}
      cachePolicy="memory-disk"
      contentFit="cover"
      contentPosition="center"
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      testID={testID}
      transition={reducedMotion ? 0 : 180}
    />
  );
}

const shown = (details: (string | null)[]) =>
  details.filter((detail): detail is string => detail !== null);

/**
 * The member's profile as a set of things they can change. Every part is its own target: tap
 * the photos, a detail or the answers to edit that part.
 */
export function ProfilePreviewCard({ onEdit, review }: ProfilePreviewCardProps) {
  const { width: viewportWidth } = useWindowDimensions();
  const [galleryWidth, setGalleryWidth] = useState<number | null>(null);
  const availableWidth = galleryWidth ?? viewportWidth - spacing.lg * 2;
  const thumbnailWidth = Math.max(0, (availableWidth - spacing.sm) / 2);
  const { profile } = review;
  const leadPhoto = review.photos[0];
  const age = profile.birthDate === null ? null : calculateAge(profile.birthDate);
  const height = profile.heightCm === null ? null : `${profile.heightCm} cm`;
  const identity = shown([profile.genderIdentity, profile.pronouns]);
  const hiddenIdentity = shown([
    profile.genderIdentity !== null && !profile.isGenderVisible ? 'gender' : null,
    profile.pronouns !== null && !profile.arePronounsVisible ? 'pronouns' : null,
  ]);
  const visibleDetails = shown([
    profile.isGenderVisible ? profile.genderIdentity : null,
    profile.arePronounsVisible ? profile.pronouns : null,
    profile.isHeightVisible ? height : null,
  ]);

  return (
    <View style={styles.card}>
      {/* What other people see first: the name, the age, and only the details left visible. */}
      <View style={styles.summary}>
        <AppText variant="display">
          {profile.displayName ?? 'You'}, {age ?? '—'}
        </AppText>
        <View style={styles.detailRow} testID="review-visible-details">
          {visibleDetails.map((detail) => (
            <View key={detail} style={styles.detailPill}>
              <AppText style={styles.detailText} variant="caption">
                {detail}
              </AppText>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <AppText variant="headline">Your photos</AppText>
        <AppText variant="caption">{review.photos.length} of 6</AppText>
      </View>
      <Pressable
        accessibilityLabel="Edit photos"
        accessibilityRole="button"
        onPress={() => onEdit('photos')}
        style={({ pressed }) => [styles.photos, pressed && styles.dimmed]}
      >
        {leadPhoto === undefined ? (
          <View style={[styles.leadPhotoFrame, styles.emptyPhoto]}>
            <AppText style={styles.muted}>Add your photos</AppText>
          </View>
        ) : (
          <View style={styles.leadPhotoFrame}>
            <ProfilePhoto
              label="Lead profile photo preview"
              testID="review-lead-photo"
              uri={leadPhoto.deliveryUrl}
            />
            <EditHint style={styles.editBadge} />
          </View>
        )}
        <View
          onLayout={(event) => setGalleryWidth(event.nativeEvent.layout.width)}
          style={styles.photoStrip}
          testID="review-photo-gallery"
        >
          {review.photos.slice(1).map((photo, index) => (
            <View
              key={photo.id}
              style={[styles.thumbnail, { width: thumbnailWidth, height: thumbnailWidth * 1.25 }]}
              testID={`review-photo-frame-${index + 1}`}
            >
              <ProfilePhoto label={`Profile photo ${index + 2} preview`} uri={photo.deliveryUrl} />
            </View>
          ))}
        </View>
      </Pressable>

      <View style={styles.sectionHeader}>
        <AppText variant="headline">About you</AppText>
      </View>
      <View style={styles.rows}>
        <EditRow
          label="Name"
          value={profile.displayName ?? 'Add your name'}
          onEdit={onEdit}
          step="name"
        />
        <EditRow
          label="Age"
          value={age?.toString() ?? 'Add your birthday'}
          note="Your birthday itself stays private."
          onEdit={onEdit}
          step="birthday"
        />
        <EditRow
          label="Location"
          value={profile.locationLabel ?? 'Add your location'}
          note="Your exact location stays private."
          onEdit={onEdit}
          step="location"
        />
        <EditRow
          label="Gender and pronouns"
          value={identity.length === 0 ? 'Add how you identify' : identity.join(' · ')}
          note={
            hiddenIdentity.length === 0
              ? undefined
              : `Your ${hiddenIdentity.join(' and ')} ${hiddenIdentity.length === 1 ? 'is' : 'are'} hidden on your profile.`
          }
          onEdit={onEdit}
          step="identity"
        />
        <EditRow
          label="Height"
          value={height ?? 'Add your height'}
          note={height !== null && !profile.isHeightVisible ? 'Hidden on your profile.' : undefined}
          onEdit={onEdit}
          step="height"
        />
        <EditRow
          label="Looking for"
          value={
            profile.relationshipIntent === null
              ? 'Add what you’re looking for'
              : intentLabels[profile.relationshipIntent]
          }
          onEdit={onEdit}
          step="preferences"
          last
        />
      </View>

      <View style={styles.sectionHeader}>
        <AppText variant="headline">Conversation starters</AppText>
        <EditHint />
      </View>
      <Pressable
        accessibilityLabel="Edit prompts"
        accessibilityRole="button"
        onPress={() => onEdit('prompts')}
        style={({ pressed }) => [styles.prompts, pressed && styles.dimmed]}
      >
        {review.prompts.length === 0 ? (
          <View style={styles.promptCard}>
            <AppText style={styles.muted}>Add three answers people can reply to</AppText>
          </View>
        ) : (
          review.prompts.map((answer) => {
            const prompt = PROFILE_PROMPT_CATALOGUE.find((item) => item.id === answer.promptId);

            return (
              <View key={answer.id} style={styles.promptCard}>
                <AppText style={styles.promptQuestion} variant="caption">
                  {prompt?.text}
                </AppText>
                <AppText style={styles.promptAnswer}>{answer.answer}</AppText>
              </View>
            );
          })
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  detailPill: {
    backgroundColor: colors.sand,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  detailRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  detailText: { color: colors.ink },
  summary: { gap: spacing.sm },
  dimmed: { opacity: 0.85 },
  editBadge: {
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    position: 'absolute',
    right: spacing.md,
    top: spacing.md,
  },
  editHintText: { color: colors.plum, fontFamily: typography.family.medium },
  editHint: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  emptyPhoto: { alignItems: 'center', justifyContent: 'center' },
  leadPhotoFrame: {
    aspectRatio: 0.8,
    backgroundColor: colors.sand,
    borderCurve: 'continuous',
    borderRadius: radii.lg,
    overflow: 'hidden',
    width: '100%',
  },
  muted: { color: colors.muted },
  photoStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photos: { gap: spacing.sm },
  pressed: { backgroundColor: colors.sand },
  promptAnswer: {
    fontFamily: typography.family.serif,
    fontSize: typography.size.quote,
    letterSpacing: -0.2,
    lineHeight: 28,
  },
  promptCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderCurve: 'continuous',
    borderRadius: radii.lg,
    borderWidth: hairline,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  promptQuestion: { fontFamily: typography.family.medium },
  prompts: { gap: spacing.sm },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  rowDivider: { borderBottomColor: colors.border, borderBottomWidth: hairline },
  rowNote: { marginTop: 2 },
  rowText: { flex: 1, gap: 2 },
  rows: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderCurve: 'continuous',
    borderRadius: radii.lg,
    borderWidth: hairline,
    overflow: 'hidden',
  },
  sectionHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  thumbnail: {
    backgroundColor: colors.sand,
    borderCurve: 'continuous',
    borderRadius: radii.md,
    overflow: 'hidden',
  },
});

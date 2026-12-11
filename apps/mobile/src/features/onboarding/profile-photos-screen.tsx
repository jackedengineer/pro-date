import {
  PROFILE_PHOTO_MAX_COUNT,
  PROFILE_PHOTO_MIN_COUNT,
  type ProfilePhoto,
} from '@pro-date/contracts';
import { Image } from 'expo-image';
import Plus from 'lucide-react-native/icons/plus';
import X from 'lucide-react-native/icons/x';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import { useReducedMotionPreference } from '../../theme/motion';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { errorText } from '../../api/error-text';
import type { LocalProfilePhoto } from '../../api/profile-photos';
import { AppText } from '../../components/app-text';
import { colors, radii, spacing, typography } from '../../theme/tokens';
import { DraftStep } from './draft-step';
import { DraggablePhoto } from './draggable-photo';
import { ProfileStepFooter } from './profile-step-footer';
import { useLoad } from './use-load';
import { useStepSave } from './use-step-save';

interface ProfilePhotosScreenProps {
  completePhotos: (photoIds: string[]) => Promise<void>;
  loadPhotos: () => Promise<ProfilePhoto[]>;
  onBack?: (() => void) | undefined;
  pickPhoto: () => Promise<LocalProfilePhoto | null>;
  removePhoto: (photoId: string) => Promise<ProfilePhoto[]>;
  uploadPhoto: (photo: LocalProfilePhoto, position: number) => Promise<ProfilePhoto[]>;
}

const PHOTO_CARD_ASPECT_RATIO = 4 / 5;
const reorderings = [
  { Icon: ArrowLeft, direction: 'earlier', offset: -1 },
  { Icon: ArrowRight, direction: 'later', offset: 1 },
] as const;

function getPhotoCardSize(gridWidth: number) {
  const width = Math.max(0, (gridWidth - spacing.md) / 2);

  return {
    height: width / PHOTO_CARD_ASPECT_RATIO,
    width,
  };
}

function sortPhotos(photos: ProfilePhoto[]): ProfilePhoto[] {
  return [...photos].sort((left, right) => left.position - right.position);
}

export function ProfilePhotosScreen({
  completePhotos,
  loadPhotos,
  onBack,
  pickPhoto,
  removePhoto,
  uploadPhoto,
}: ProfilePhotosScreenProps) {
  const reducedMotion = useReducedMotionPreference();
  const { width: viewportWidth } = useWindowDimensions();
  const load = useCallback(async () => sortPhotos(await loadPhotos()), [loadPhotos]);
  const draft = useLoad<ProfilePhoto[]>(load, [], 'Couldn’t load your photo draft.');
  const { data: photos, setData: setPhotos } = draft;
  const { errorMessage, isSaving, save, setErrorMessage } = useStepSave(
    'Couldn’t commit your photos.',
  );
  const [activePosition, setActivePosition] = useState<number | null>(null);
  const [measuredGridWidth, setMeasuredGridWidth] = useState<number | null>(null);
  const isBusy = activePosition !== null || isSaving;
  const photosByPosition = new Map(photos.map((photo) => [photo.position, photo]));
  const gridWidth = measuredGridWidth ?? Math.max(0, viewportWidth - spacing.lg * 2);
  const photoCardSize = getPhotoCardSize(gridWidth);

  const measureGrid = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;

    setMeasuredGridWidth((currentWidth) =>
      currentWidth === null || Math.abs(currentWidth - nextWidth) >= 0.5 ? nextWidth : currentWidth,
    );
  }, []);

  const changePhotos = async (
    position: number,
    fallback: string,
    change: () => Promise<ProfilePhoto[] | null>,
  ) => {
    setErrorMessage(null);
    setActivePosition(position);

    try {
      const changed = await change();
      if (changed !== null) setPhotos(sortPhotos(changed));
    } catch (error: unknown) {
      setErrorMessage(errorText(error, fallback));
    } finally {
      setActivePosition(null);
    }
  };

  const addPhoto = (position: number) =>
    changePhotos(position, 'Couldn’t add that photo.', async () => {
      const selectedPhoto = await pickPhoto();

      return selectedPhoto === null ? null : uploadPhoto(selectedPhoto, position);
    });

  const movePhoto = (from: number, to: number) => {
    if (from === to || isBusy) return;

    setPhotos((current) => {
      const moved = current[from];
      if (moved === undefined || to < 0 || to >= current.length) return current;
      const next = current.filter((_, position) => position !== from);
      next.splice(to, 0, moved);

      return next.map((photo, position) => ({ ...photo, position }));
    });
  };

  const confirmRemove = (photo: ProfilePhoto, position: number) =>
    Alert.alert(
      'Remove this photo?',
      'It will be deleted from your Merge profile and media storage.',
      [
        { style: 'cancel', text: 'Keep photo' },
        {
          onPress: () =>
            void changePhotos(position, 'Couldn’t remove that photo.', () => removePhoto(photo.id)),
          style: 'destructive',
          text: 'Remove',
        },
      ],
    );

  return (
    <DraftStep
      count={`${photos.length} / ${PROFILE_PHOTO_MAX_COUNT} added`}
      current={7}
      draft={draft}
      errorStyle={styles.loadError}
      errorTitle="Photos unavailable"
      eyebrow="Your photos"
      footer={
        <ProfileStepFooter
          accessibilityLabel="Commit photos and continue"
          disabled={photos.length < PROFILE_PHOTO_MIN_COUNT || activePosition !== null}
          errorMessage={errorMessage}
          isSaving={isSaving}
          onPress={() => void save(() => completePhotos(photos.map((photo) => photo.id)))}
        />
      }
      loadingText="Fetching your photo draft…"
      onBack={isBusy ? undefined : onBack}
      retryLabel="Retry loading photos"
      supportingText="Add four to six photos. A clear face, your favourite places, and life beyond the laptop. Hold and drag to reorder; the first photo is your main one."
      title="A little more you."
    >
      <View onLayout={measureGrid} style={styles.grid} testID="profile-photo-grid">
        {Array.from({ length: PROFILE_PHOTO_MAX_COUNT }, (_, index) => {
          const currentPhoto = photosByPosition.get(index);

          if (currentPhoto === undefined) {
            const isUploading = activePosition === index;

            return (
              <Pressable
                accessibilityLabel={`Add photo ${index + 1}`}
                accessibilityRole="button"
                accessibilityState={{
                  busy: isUploading,
                  disabled: isBusy,
                }}
                disabled={isBusy}
                key={`empty-${index}`}
                onPress={() => void addPhoto(index)}
                style={({ pressed }) => [
                  styles.photoCard,
                  photoCardSize,
                  styles.emptyCard,
                  pressed && styles.cardPressed,
                ]}
              >
                <View
                  pointerEvents="none"
                  style={styles.emptyContent}
                  testID={`empty-photo-content-${index}`}
                >
                  {isUploading ? (
                    <>
                      <ActivityIndicator color={colors.plum} />
                      <AppText style={styles.addLabel} variant="caption">
                        Uploading…
                      </AppText>
                    </>
                  ) : (
                    <>
                      <View style={styles.addIcon}>
                        <Plus size={24} color={colors.plum} />
                      </View>
                      <AppText style={styles.addLabel} variant="caption">
                        {index === 0 ? 'Add lead photo' : `Add photo ${index + 1}`}
                      </AppText>
                    </>
                  )}
                </View>
              </Pressable>
            );
          }

          const photoOrderIndex = photos.findIndex((photo) => photo.id === currentPhoto.id);

          return (
            <DraggablePhoto
              key={currentPhoto.id}
              testID={`profile-photo-slot-${index}`}
              style={[styles.photoCard, photoCardSize]}
              index={photoOrderIndex}
              count={photos.length}
              columns={2}
              cellWidth={photoCardSize.width}
              cellHeight={photoCardSize.height}
              gap={spacing.md}
              disabled={isBusy}
              onMove={movePhoto}
            >
              <Image
                accessible
                accessibilityLabel={
                  index === 0 ? 'Lead profile photo' : `Profile photo ${index + 1}`
                }
                accessibilityIgnoresInvertColors
                cachePolicy="memory-disk"
                contentFit="cover"
                contentPosition="center"
                source={{ uri: currentPhoto.deliveryUrl }}
                style={StyleSheet.absoluteFill}
                testID={`profile-photo-image-${index}`}
                transition={reducedMotion ? 0 : 180}
              />
              <View pointerEvents="none" style={styles.imageOutline} />
              <View style={styles.photoHeader}>
                <View style={styles.positionBadge}>
                  <AppText style={styles.positionText} variant="caption">
                    {index === 0 ? 'Main' : `${index + 1}`}
                  </AppText>
                </View>
                <Pressable
                  accessibilityLabel={`Remove photo ${index + 1}`}
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() => confirmRemove(currentPhoto, index)}
                  style={styles.roundButton}
                >
                  {activePosition === index ? (
                    <ActivityIndicator color={colors.ink} size="small" />
                  ) : (
                    <X size={20} color={colors.ink} />
                  )}
                </Pressable>
              </View>
              <View style={styles.reorderRow}>
                {reorderings.map(({ Icon, direction, offset }) => {
                  const destination = photoOrderIndex + offset;
                  const isEdge = destination < 0 || destination >= photos.length;

                  return (
                    <Pressable
                      accessibilityLabel={`Move photo ${index + 1} ${direction}`}
                      accessibilityRole="button"
                      disabled={isEdge || isBusy}
                      key={direction}
                      onPress={() => movePhoto(photoOrderIndex, destination)}
                      style={[styles.roundButton, isEdge && styles.reorderButtonDisabled]}
                    >
                      <Icon size={18} color={colors.ink} />
                    </Pressable>
                  );
                })}
              </View>
            </DraggablePhoto>
          );
        })}
      </View>
    </DraftStep>
  );
}

const styles = StyleSheet.create({
  addIcon: {
    alignItems: 'center',
    backgroundColor: colors.plumSoft,
    borderRadius: radii.pill,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  addLabel: {
    color: colors.plum,
    fontFamily: typography.family.medium,
    textAlign: 'center',
  },
  cardPressed: {
    backgroundColor: colors.plumSoft,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderColor: colors.fieldBorder,
    borderStyle: 'dashed',
    borderWidth: 1,
  },
  emptyContent: {
    alignItems: 'center',
    bottom: 0,
    gap: spacing.sm,
    justifyContent: 'center',
    left: 0,
    padding: spacing.md,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  loadError: { marginTop: spacing.sm },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  photoCard: {
    backgroundColor: colors.border,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  imageOutline: {
    bottom: 0,
    borderColor: 'rgba(33, 26, 31, 0.12)',
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  photoHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.sm,
  },
  positionBadge: {
    backgroundColor: 'rgba(33, 26, 31, 0.72)',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  positionText: {
    color: colors.white,
    fontFamily: typography.family.medium,
    fontSize: 12,
  },
  roundButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: radii.pill,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  reorderButtonDisabled: {
    opacity: 0.38,
  },
  reorderRow: {
    bottom: spacing.sm,
    flexDirection: 'row',
    gap: spacing.sm,
    position: 'absolute',
    right: spacing.sm,
  },
});

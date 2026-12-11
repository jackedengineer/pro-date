import type { ProfileReviewMissingSection } from '@pro-date/contracts';
import { eq, sql } from 'drizzle-orm';

import type { Database } from './client.js';
import { buildProfilePhotoListQuery } from './profile-photo-repository.js';
import { buildProfilePromptListQuery } from './profile-prompt-repository.js';
import { toProfileCheckpoint, type ProfileCheckpointRecord } from './profile-repository.js';
import { profiles, users } from './schema.js';

export interface ProfilePublicationRecord {
  profile: ProfileCheckpointRecord;
  publishedAt: Date | null;
}

export class ProfileIncompleteError extends Error {
  constructor(readonly missingSections: ProfileReviewMissingSection[]) {
    super('The profile is not ready to publish.');
    this.name = 'ProfileIncompleteError';
  }
}

function hasContiguousPositions(positions: number[], minimumCount: number): boolean {
  return (
    positions.length >= minimumCount && positions.every((position, index) => position === index)
  );
}

export function findMissingProfileSections(
  profile: ProfileCheckpointRecord | null,
  photoPositions: number[],
  promptPositions: number[],
): ProfileReviewMissingSection[] {
  const missingSections: ProfileReviewMissingSection[] = [];
  const basicsComplete =
    profile !== null &&
    profile.displayName !== null &&
    profile.birthDate !== null &&
    profile.genderIdentity !== null &&
    profile.pronouns !== null &&
    profile.interestedIn.length > 0 &&
    profile.relationshipIntent !== null &&
    profile.hasLocation &&
    profile.heightCm !== null;

  if (!basicsComplete) missingSections.push('BASICS');
  if (!hasContiguousPositions(photoPositions, 4)) missingSections.push('PHOTOS');
  if (promptPositions.length !== 3 || !hasContiguousPositions(promptPositions, 3)) {
    missingSections.push('PROMPTS');
  }

  return missingSections;
}

function buildProfilePublicationStateQuery(database: Database, userId: string) {
  return database
    .select({
      arePronounsVisible: profiles.arePronounsVisible,
      birthDate: profiles.birthDate,
      displayName: profiles.displayName,
      genderIdentity: profiles.genderIdentity,
      hasLocation: sql<boolean>`${profiles.location} is not null`,
      heightCm: profiles.heightCm,
      interestedIn: profiles.interestedIn,
      isGenderVisible: profiles.isGenderVisible,
      isHeightVisible: profiles.isHeightVisible,
      locationLocality: profiles.locationLocality,
      locationRegion: profiles.locationRegion,
      onboardingStatus: users.onboardingStatus,
      onboardingStep: users.onboardingStep,
      pronouns: profiles.pronouns,
      publishedAt: profiles.publishedAt,
      relationshipIntent: profiles.relationshipIntent,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(profiles.userId, userId))
    .limit(1);
}

export function buildProfilePublicationQuery(database: Database, userId: string) {
  return database
    .update(profiles)
    .set({ publishedAt: sql`coalesce(${profiles.publishedAt}, now())`, updatedAt: sql`now()` })
    .where(eq(profiles.userId, userId))
    .returning({ publishedAt: profiles.publishedAt });
}

export function buildProfileCompletionQuery(database: Database, userId: string) {
  return database
    .update(users)
    .set({ onboardingStatus: 'COMPLETE', onboardingStep: 'COMPLETE', updatedAt: sql`now()` })
    .where(eq(users.id, userId));
}

export function createProfilePublicationRepository(database: Database) {
  return {
    async find(userId: string): Promise<ProfilePublicationRecord | null> {
      const [row] = await buildProfilePublicationStateQuery(database, userId);
      if (row === undefined) return null;
      return { profile: toProfileCheckpoint(row, row), publishedAt: row.publishedAt };
    },

    publish: (userId: string): Promise<ProfilePublicationRecord> =>
      database.transaction(async (transaction) => {
        const [row] = await buildProfilePublicationStateQuery(transaction, userId).for('update');
        const photos = await buildProfilePhotoListQuery(transaction, userId);
        const prompts = await buildProfilePromptListQuery(transaction, userId);
        const profile = row === undefined ? null : toProfileCheckpoint(row, row);
        const missingSections = findMissingProfileSections(
          profile,
          photos.map((photo) => photo.position),
          prompts.map((prompt) => prompt.position),
        );

        if (missingSections.length > 0 || profile === null) {
          throw new ProfileIncompleteError(missingSections);
        }

        const [publication] = await buildProfilePublicationQuery(transaction, userId);
        await buildProfileCompletionQuery(transaction, userId);

        if (!publication?.publishedAt) {
          throw new Error('The profile publication timestamp could not be persisted.');
        }

        return {
          profile: { ...profile, onboardingStatus: 'COMPLETE', onboardingStep: 'COMPLETE' },
          publishedAt: publication.publishedAt,
        };
      }),
  };
}

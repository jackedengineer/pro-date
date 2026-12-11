import { PROFILE_PHOTO_MIN_COUNT } from '@pro-date/contracts';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';

import { queryRows, requireRow, type Database } from './client.js';
import { buildOnboardingProgressQuery, requireProgress } from './profile-repository.js';
import { profilePhotos, profiles, pullRequests } from './schema.js';

/** A published profile must keep its minimum photos; otherwise it silently leaves discovery. */
export class ProfilePhotoMinimumError extends Error {
  constructor() {
    super('A published profile must keep its minimum number of photos.');
    this.name = 'ProfilePhotoMinimumError';
  }
}

export function assertPhotoRemovalAllowed(isPublished: boolean, photoCount: number): void {
  if (isPublished && photoCount <= PROFILE_PHOTO_MIN_COUNT) throw new ProfilePhotoMinimumError();
}

const profilePhotoSelection = {
  bytes: profilePhotos.bytes,
  format: profilePhotos.format,
  height: profilePhotos.height,
  id: profilePhotos.id,
  position: profilePhotos.position,
  providerAssetId: profilePhotos.providerAssetId,
  providerPublicId: profilePhotos.providerPublicId,
  providerVersion: profilePhotos.providerVersion,
  width: profilePhotos.width,
};

export type ProfilePhotoRecord = Pick<
  typeof profilePhotos.$inferSelect,
  keyof typeof profilePhotoSelection
>;
export type NewProfilePhotoRecord = Omit<ProfilePhotoRecord, 'id'>;

const ownedPhoto = (userId: string, photoId: string) =>
  and(eq(profilePhotos.userId, userId), eq(profilePhotos.id, photoId));

export function buildProfilePhotoInsertQuery(
  database: Database,
  userId: string,
  photo: NewProfilePhotoRecord,
) {
  return database
    .insert(profilePhotos)
    .values({ ...photo, userId })
    .returning(profilePhotoSelection);
}

export function buildProfilePhotoListQuery(database: Database, userId: string) {
  return database
    .select(profilePhotoSelection)
    .from(profilePhotos)
    .where(eq(profilePhotos.userId, userId))
    .orderBy(profilePhotos.position);
}

export function buildProfilePhotoDeleteQuery(database: Database, userId: string, photoId: string) {
  return database
    .delete(profilePhotos)
    .where(ownedPhoto(userId, photoId))
    .returning(profilePhotoSelection);
}

export function buildProfilePhotoCompactQuery(
  database: Database,
  userId: string,
  deletedPosition: number,
) {
  return database
    .update(profilePhotos)
    .set({ position: sql<number>`${profilePhotos.position} - 1`, updatedAt: sql`now()` })
    .where(and(eq(profilePhotos.userId, userId), gt(profilePhotos.position, deletedPosition)));
}

export function buildProfilePhotoOrderUpdateQuery(
  database: Database,
  userId: string,
  photoIds: string[],
) {
  const positions = photoIds.map(
    (photoId, position) => sql`when ${photoId}::uuid then ${position}::smallint`,
  );

  return database
    .update(profilePhotos)
    .set({
      position: sql<number>`case ${profilePhotos.id} ${sql.join(positions, sql.raw(' '))} else ${profilePhotos.position} end`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(profilePhotos.userId, userId), inArray(profilePhotos.id, photoIds)))
    .returning(profilePhotoSelection);
}

/** Every place a Cloudinary profile asset can still be shown: a profile, or a pull request snapshot. */
export function buildReferencedPhotoAssetQueries(database: Database, publicIds: string[]) {
  return [
    database
      .select({ publicId: profilePhotos.providerPublicId })
      .from(profilePhotos)
      .where(inArray(profilePhotos.providerPublicId, publicIds)),
    database
      .select({ publicId: pullRequests.photoPublicId })
      .from(pullRequests)
      .where(inArray(pullRequests.photoPublicId, publicIds)),
  ] as const;
}

/** Lets one transaction pass through duplicate positions while it renumbers photos. */
const deferPositionCheck = sql`set constraints profile_photos_user_position_unique deferred`;

export function createProfilePhotoRepository(database: Database) {
  return {
    complete: (userId: string, photoIds: string[]) =>
      database.transaction(async (transaction) => {
        const ownedPhotos = await transaction
          .select({ id: profilePhotos.id })
          .from(profilePhotos)
          .where(and(eq(profilePhotos.userId, userId), inArray(profilePhotos.id, photoIds)));

        if (ownedPhotos.length !== photoIds.length) {
          throw new Error('Every profile photo must belong to the current user.');
        }

        await transaction.execute(deferPositionCheck);
        await buildProfilePhotoOrderUpdateQuery(transaction, userId, photoIds);
        const { onboardingStep } = requireProgress(
          await buildOnboardingProgressQuery(transaction, userId, 'PROMPTS'),
        );
        return { onboardingStep, photos: await buildProfilePhotoListQuery(transaction, userId) };
      }),

    async list(userId: string): Promise<ProfilePhotoRecord[]> {
      return buildProfilePhotoListQuery(database, userId);
    },

    async find(userId: string, photoId: string): Promise<ProfilePhotoRecord | null> {
      const [photo] = await database
        .select(profilePhotoSelection)
        .from(profilePhotos)
        .where(ownedPhoto(userId, photoId))
        .limit(1);
      return photo ?? null;
    },

    remove: (userId: string, photoId: string) =>
      database.transaction(async (transaction) => {
        // Lock this member's photos so concurrent removals cannot both pass the minimum check.
        const owned = await transaction
          .select({ id: profilePhotos.id })
          .from(profilePhotos)
          .where(eq(profilePhotos.userId, userId))
          .for('update');

        if (!owned.some((row) => row.id === photoId)) return null;

        const [profile] = await transaction
          .select({ publishedAt: profiles.publishedAt })
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .limit(1);
        assertPhotoRemovalAllowed(profile?.publishedAt != null, owned.length);

        const [removed] = await buildProfilePhotoDeleteQuery(transaction, userId, photoId);

        if (removed === undefined) return null;

        await transaction.execute(deferPositionCheck);
        await buildProfilePhotoCompactQuery(transaction, userId, removed.position);

        // Pull requests snapshot the liked photo; its image must outlive the profile row.
        const [reference] = await queryRows<{ referenced: boolean }>(
          transaction,
          sql`select exists (select 1 from pull_requests where photo_public_id = ${removed.providerPublicId}) as referenced`,
        );

        return {
          photo: removed,
          photos: await buildProfilePhotoListQuery(transaction, userId),
          assetReferenced: reference?.referenced === true,
        };
      }),

    /** The subset of `publicIds` that a profile or pull request still references. */
    async referencedAssets(publicIds: string[]): Promise<Set<string>> {
      if (publicIds.length === 0) return new Set();
      const [photoRows, pullRequestRows] = await Promise.all(
        buildReferencedPhotoAssetQueries(database, publicIds),
      );
      return new Set(
        [...photoRows, ...pullRequestRows]
          .map((row) => row.publicId)
          .filter((publicId) => publicId !== null),
      );
    },

    async save(userId: string, photo: NewProfilePhotoRecord): Promise<ProfilePhotoRecord> {
      return requireRow(
        await buildProfilePhotoInsertQuery(database, userId, photo),
        'The profile photo could not be persisted.',
      );
    },
  };
}

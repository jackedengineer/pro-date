import type {
  HeightUpdate,
  IdentityUpdate,
  LocationUpdate,
  OnboardingStatus,
  OnboardingStep,
  PreferencesUpdate,
  ProfileResponse,
} from '@pro-date/contracts';
import { eq, sql, type SQL } from 'drizzle-orm';

import { requireRow, type Database } from './client.js';
import { snapToPrivacyGrid } from './location-privacy.js';
import { profiles, users } from './schema.js';

export type ProfileCheckpointRecord = ProfileResponse['data'];

const profileDraftSelection = {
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
  pronouns: profiles.pronouns,
  relationshipIntent: profiles.relationshipIntent,
};

type ProfileColumns = Omit<typeof profiles.$inferInsert, 'userId' | 'location'> & {
  location?: SQL;
};
type ProfileDraft = Awaited<ReturnType<typeof buildProfileUpsertQuery>>[number];

function formatLocationLabel(locality: string | null, region: string | null): string | null {
  const parts = [locality, region].filter(
    (part, index, values) => part !== null && values.indexOf(part) === index,
  );

  return parts.length === 0 ? null : parts.join(', ');
}

export function toProfileCheckpoint(
  profile: ProfileDraft,
  progress: Pick<ProfileCheckpointRecord, 'onboardingStatus' | 'onboardingStep'>,
): ProfileCheckpointRecord {
  return {
    arePronounsVisible: profile.arePronounsVisible,
    birthDate: profile.birthDate,
    displayName: profile.displayName,
    genderIdentity: profile.genderIdentity,
    hasLocation: profile.hasLocation,
    heightCm: profile.heightCm,
    interestedIn: profile.interestedIn as ProfileCheckpointRecord['interestedIn'],
    isGenderVisible: profile.isGenderVisible,
    isHeightVisible: profile.isHeightVisible,
    locationLabel: formatLocationLabel(profile.locationLocality, profile.locationRegion),
    onboardingStatus: progress.onboardingStatus,
    onboardingStep: progress.onboardingStep,
    pronouns: profile.pronouns,
    relationshipIntent: profile.relationshipIntent as ProfileCheckpointRecord['relationshipIntent'],
  };
}

export function buildProfileUpsertQuery(
  database: Database,
  userId: string,
  values: ProfileColumns,
) {
  return database
    .insert(profiles)
    .values({ ...values, userId })
    .onConflictDoUpdate({ set: { ...values, updatedAt: sql`now()` }, target: profiles.userId })
    .returning(profileDraftSelection);
}

export function locationColumns(location: LocationUpdate) {
  // Never persist device precision: discovery radius checks would expose it (see location-privacy).
  const { latitude, longitude } = snapToPrivacyGrid(location);
  return {
    location: sql`ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography`,
    locationCountryCode: location.countryCode,
    locationLocality: location.locality,
    locationRegion: location.region,
  };
}

export const heightColumns = (height: HeightUpdate) => ({
  heightCm: height.centimeters,
  isHeightVisible: height.isVisible,
});

export function buildOnboardingProgressQuery(
  database: Database,
  userId: string,
  nextStep: OnboardingStep,
) {
  return database
    .update(users)
    .set({
      onboardingStatus: sql<OnboardingStatus>`greatest(${users.onboardingStatus}, ${'IN_PROGRESS'}::onboarding_status)`,
      onboardingStep: sql<OnboardingStep>`greatest(${users.onboardingStep}, ${nextStep}::onboarding_step)`,
      updatedAt: sql`now()`,
    })
    .where(eq(users.id, userId))
    .returning({ onboardingStatus: users.onboardingStatus, onboardingStep: users.onboardingStep });
}

export const requireProgress = <Progress>(rows: Progress[]) =>
  requireRow(rows, 'The onboarding checkpoint could not be persisted.');

const isBlank = (value: unknown) =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

export function createProfileRepository(database: Database) {
  /** Saves one onboarding answer and moves the member on, unless its columns came back blank. */
  const save = (
    userId: string,
    values: ProfileColumns,
    nextStep: OnboardingStep,
    columns: (keyof ProfileDraft)[],
    answer: string,
  ) =>
    database.transaction(async (transaction) => {
      const [profile] = await buildProfileUpsertQuery(transaction, userId, values);
      const progress = await buildOnboardingProgressQuery(transaction, userId, nextStep);
      if (profile === undefined || columns.some((column) => isBlank(profile[column])))
        throw new Error(`The ${answer} could not be persisted.`);
      return toProfileCheckpoint(profile, requireProgress(progress));
    });

  return {
    saveDisplayName: (userId: string, displayName: string) =>
      save(userId, { displayName }, 'BIRTHDAY', ['displayName'], 'profile'),
    saveBirthDate: (userId: string, birthDate: string) =>
      save(userId, { birthDate }, 'IDENTITY', ['birthDate'], 'birthday'),
    saveIdentity: (userId: string, identity: IdentityUpdate) =>
      save(userId, identity, 'PREFERENCES', ['genderIdentity', 'pronouns'], 'identity details'),
    savePreferences: (userId: string, preferences: PreferencesUpdate) =>
      save(
        userId,
        preferences,
        'LOCATION',
        ['relationshipIntent', 'interestedIn'],
        'dating preferences',
      ),
    saveLocation: (userId: string, location: LocationUpdate) =>
      save(
        userId,
        locationColumns(location),
        'DETAILS',
        ['hasLocation', 'locationLocality'],
        'location',
      ),
    saveHeight: (userId: string, height: HeightUpdate) =>
      save(userId, heightColumns(height), 'PHOTOS', ['heightCm'], 'height'),
  };
}

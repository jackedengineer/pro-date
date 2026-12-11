import { describe, expect, it } from 'vitest';

import { snapToPrivacyGrid } from '../src/location-privacy.js';
import {
  buildOnboardingProgressQuery,
  buildProfileUpsertQuery,
  heightColumns,
  locationColumns,
} from '../src/profile-repository.js';
import { mockDatabase } from './recording-database.js';

const userId = '729438da-99b3-4d3d-b566-bfe94401829b';
const upsert = (values: Parameters<typeof buildProfileUpsertQuery>[2]) =>
  buildProfileUpsertQuery(mockDatabase, userId, values).toSQL();

describe('profile repository', () => {
  it.each([
    ['display-name', { displayName: 'Ada' }],
    ['calendar-date', { birthDate: '2000-02-29' }],
  ])('builds an idempotent %s upsert keyed by internal user ID', (_, values) => {
    const { params, sql } = upsert(values);
    const [saved] = Object.values(values);

    expect(sql).toContain('insert into "profiles"');
    expect(sql).toContain('on conflict ("user_id") do update');
    expect(sql).toContain('returning');
    expect(sql).toContain('"birth_date"');
    expect(sql).toContain('"display_name"');
    expect(params).toEqual([userId, saved, saved]);
    expect(sql).not.toContain('clerk_subject');
  });

  it('advances the user to the next resumable onboarding checkpoint', () => {
    const { params, sql } = buildOnboardingProgressQuery(mockDatabase, userId, 'BIRTHDAY').toSQL();

    expect(sql).toContain('update "users"');
    expect(sql).toContain('greatest("users"."onboarding_status", $1::onboarding_status)');
    expect(sql).toContain('greatest("users"."onboarding_step", $2::onboarding_step)');
    expect(sql).toContain('returning "onboarding_status", "onboarding_step"');
    expect(params).toEqual(['IN_PROGRESS', 'BIRTHDAY', userId]);
  });

  it('builds an idempotent identity upsert with visibility controls', () => {
    const { params, sql } = upsert({
      arePronounsVisible: true,
      genderIdentity: 'Non-binary',
      isGenderVisible: false,
      pronouns: 'they/them',
    });
    const saved = ['Non-binary', 'they/them', false, true];

    expect(sql).toContain('on conflict ("user_id") do update');
    expect(sql).not.toContain('clerk_subject');
    expect(params).toEqual([userId, ...saved, ...saved]);
  });

  it('builds an idempotent dating-preferences upsert', () => {
    const { params, sql } = upsert({
      interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
      relationshipIntent: 'LONG_TERM',
    });

    expect(sql).toContain('on conflict ("user_id") do update');
    expect(params).toContain('LONG_TERM');
    expect(params).toContain('{"WOMEN","NON_BINARY_PEOPLE"}');
  });

  it('stores only a privacy-grid point as a parameterized PostGIS geography', () => {
    const device = { latitude: 19.076, longitude: 72.8777 };
    const snapped = snapToPrivacyGrid(device);
    const { params, sql } = upsert(
      locationColumns({
        countryCode: 'IN',
        locality: 'Mumbai',
        region: 'Maharashtra',
        ...device,
      }),
    );

    expect(sql).toContain('ST_SetSRID(ST_MakePoint(');
    expect(sql).toContain('::geography');
    expect(sql).not.toContain('returning "location"');
    expect(params).toContain(snapped.longitude);
    expect(params).toContain(snapped.latitude);
    expect(params).not.toContain(device.longitude);
    expect(params).not.toContain(device.latitude);
  });

  it('builds an idempotent canonical-height upsert', () => {
    const { params, sql } = upsert(heightColumns({ centimeters: 173, isVisible: true }));

    expect(sql).toContain('on conflict ("user_id") do update');
    expect(params).toEqual([userId, 173, true, 173, true]);
  });

  it.each([
    ['a saved birthday to the identity', 'IDENTITY'],
    ['identity to the PREFERENCES', 'PREFERENCES'],
    ['preferences to the LOCATION', 'LOCATION'],
    ['location to the DETAILS', 'DETAILS'],
    ['height to the PHOTOS', 'PHOTOS'],
  ] as const)('advances %s checkpoint', (_, nextStep) => {
    const { params } = buildOnboardingProgressQuery(mockDatabase, userId, nextStep).toSQL();

    expect(params).toEqual(['IN_PROGRESS', nextStep, userId]);
  });
});

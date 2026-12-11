import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  onboardingStatus,
  onboardingStep,
  profilePhotos,
  profilePromptAnswers,
  profiles,
  users,
} from '../src/schema.js';

const column = (table: PgTable, name: string) =>
  getTableConfig(table).columns.find((candidate) => candidate.name === name);

describe('users schema', () => {
  it('uses an internal UUID and a unique Clerk subject', () => {
    expect(column(users, 'id')).toMatchObject({ hasDefault: true, notNull: true, primary: true });
    expect(column(users, 'clerk_subject')).toMatchObject({ isUnique: true, notNull: true });
  });

  it('keeps the persisted onboarding states aligned with the API contract', () => {
    expect(onboardingStatus.enumValues).toEqual(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETE']);
    expect(onboardingStep.enumValues).toEqual([
      'NAME',
      'BIRTHDAY',
      'IDENTITY',
      'PREFERENCES',
      'LOCATION',
      'DETAILS',
      'PHOTOS',
      'PROMPTS',
      'REVIEW',
      'COMPLETE',
    ]);
  });

  it('does not duplicate provider-managed email or phone data', () => {
    const columnNames = getTableConfig(users).columns.map((column) => column.name);

    expect(columnNames).not.toContain('email_address');
    expect(columnNames).not.toContain('phone_number');
  });
});

describe('profiles schema', () => {
  it('stores one normalized profile draft per internal user', () => {
    const { foreignKeys, indexes } = getTableConfig(profiles);

    expect(column(profiles, 'user_id')).toMatchObject({ notNull: true, primary: true });
    expect(column(profiles, 'birth_date')).toMatchObject({ dataType: 'string', notNull: false });
    for (const name of ['display_name', 'gender_identity', 'pronouns', 'relationship_intent'])
      expect(column(profiles, name)).toMatchObject({ notNull: false });
    expect(column(profiles, 'interested_in')?.getSQLType()).toBe('varchar(24)[]');
    expect(column(profiles, 'location')?.getSQLType()).toBe('geography(point, 4326)');
    expect(column(profiles, 'height_cm')).toMatchObject({ dataType: 'number', notNull: false });
    expect(indexes.map((index) => index.config.name)).toContain('profiles_location_gist');
    expect(foreignKeys).toHaveLength(1);
  });

  it('uses relational PostgreSQL columns rather than document storage', () => {
    const sqlTypes = getTableConfig(profiles).columns.map((column) => column.getSQLType());

    expect(sqlTypes).not.toContain('json');
    expect(sqlTypes).not.toContain('jsonb');
  });
});

describe('profile photos schema', () => {
  it('stores provider identity and presentation order relationally', () => {
    const { checks, foreignKeys, uniqueConstraints } = getTableConfig(profilePhotos);

    expect(column(profilePhotos, 'id')).toMatchObject({
      notNull: true,
      hasDefault: true,
      primary: true,
    });
    expect(column(profilePhotos, 'user_id')).toMatchObject({ notNull: true });
    for (const name of ['provider_asset_id', 'provider_public_id'])
      expect(column(profilePhotos, name)).toMatchObject({ notNull: true, isUnique: true });
    expect(column(profilePhotos, 'position')).toMatchObject({ notNull: true, dataType: 'number' });
    expect(foreignKeys).toHaveLength(1);
    expect(uniqueConstraints.map((constraint) => constraint.name)).toContain(
      'profile_photos_user_position_unique',
    );
    expect(checks.map((check) => check.name)).toEqual(
      expect.arrayContaining([
        'profile_photos_bytes_check',
        'profile_photos_dimensions_check',
        'profile_photos_format_check',
        'profile_photos_position_check',
      ]),
    );
  });
});

describe('profile prompt answers schema', () => {
  it('stores ordered prompt answers without document columns', () => {
    const { checks, foreignKeys, uniqueConstraints } = getTableConfig(profilePromptAnswers);

    expect(column(profilePromptAnswers, 'prompt_id')?.getSQLType()).toBe('varchar(64)');
    expect(column(profilePromptAnswers, 'answer')?.getSQLType()).toBe('varchar(280)');
    expect(foreignKeys).toHaveLength(1);
    expect(uniqueConstraints.map((constraint) => constraint.name)).toEqual(
      expect.arrayContaining([
        'profile_prompt_answers_user_prompt_unique',
        'profile_prompt_answers_user_position_unique',
      ]),
    );
    const checkNames = checks.map((check) => check.name);
    expect(checkNames).toContain('profile_prompt_answers_position_check');
    expect(checkNames).toEqual(
      expect.arrayContaining([
        'profile_prompt_answers_prompt_id_check',
        'profile_prompt_answers_answer_shape_check',
      ]),
    );
  });
});

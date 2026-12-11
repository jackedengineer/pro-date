import { z } from 'zod';

import { onboardingStatusSchema, onboardingStepSchema } from './current-user';
import { dataResponse } from './response';

const hasNoAsciiControlCharacters = (value: string) =>
  Array.from(value).every((character) => character >= ' ' && character !== '\u007f');

const profileTextSchema = (maximumLength: number) =>
  z.string().trim().min(2).max(maximumLength).refine(hasNoAsciiControlCharacters);

export const birthDateSchema = z.iso.date();
export const displayNameSchema = profileTextSchema(40);
export const genderIdentitySchema = profileTextSchema(40);
export const pronounsSchema = profileTextSchema(30);

export const interestedInValueSchema = z.enum(['WOMEN', 'MEN', 'NON_BINARY_PEOPLE']);
export const interestedInSchema = z
  .array(interestedInValueSchema)
  .min(1)
  .max(interestedInValueSchema.options.length)
  .refine((values) => new Set(values).size === values.length, {
    message: 'Choose each dating preference only once.',
  });

export const relationshipIntentSchema = z.enum([
  'LONG_TERM',
  'LONG_TERM_OPEN_TO_SHORT',
  'SHORT_TERM_OPEN_TO_LONG',
  'SHORT_TERM',
  'FIGURING_IT_OUT',
  'FRIENDSHIP',
]);

export const identityUpdateSchema = z.strictObject({
  arePronounsVisible: z.boolean(),
  genderIdentity: genderIdentitySchema,
  isGenderVisible: z.boolean(),
  pronouns: pronounsSchema,
});

export const preferencesUpdateSchema = z.strictObject({
  interestedIn: interestedInSchema,
  relationshipIntent: relationshipIntentSchema,
});

export const locationUpdateSchema = z.strictObject({
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  latitude: z.number().finite().min(-90).max(90),
  locality: z.string().trim().min(1).max(80).refine(hasNoAsciiControlCharacters),
  longitude: z.number().finite().min(-180).max(180),
  region: z.string().trim().min(1).max(80).refine(hasNoAsciiControlCharacters).nullable(),
});

export const heightUpdateSchema = z.strictObject({
  centimeters: z.number().int().min(120).max(230),
  isVisible: z.boolean(),
});

export const updateProfileRequestSchema = z
  .strictObject({
    birthDate: birthDateSchema.optional(),
    displayName: displayNameSchema.optional(),
    height: heightUpdateSchema.optional(),
    identity: identityUpdateSchema.optional(),
    location: locationUpdateSchema.optional(),
    preferences: preferencesUpdateSchema.optional(),
  })
  .refine((profile) => Object.values(profile).filter((value) => value !== undefined).length === 1, {
    message: 'Update exactly one profile field at a time.',
    path: ['profile'],
  });

export const profileResponseSchema = dataResponse(
  z.object({
    arePronounsVisible: z.boolean(),
    birthDate: birthDateSchema.nullable(),
    displayName: displayNameSchema.nullable(),
    genderIdentity: genderIdentitySchema.nullable(),
    hasLocation: z.boolean(),
    heightCm: heightUpdateSchema.shape.centimeters.nullable(),
    interestedIn: interestedInSchema.or(z.tuple([])),
    isGenderVisible: z.boolean(),
    isHeightVisible: z.boolean(),
    locationLabel: z.string().min(1).max(164).nullable(),
    onboardingStatus: onboardingStatusSchema,
    onboardingStep: onboardingStepSchema,
    pronouns: pronounsSchema.nullable(),
    relationshipIntent: relationshipIntentSchema.nullable(),
  }),
);

export function isAtLeastAge(
  birthDate: string,
  referenceDate: string,
  minimumAge: number,
): boolean {
  if (
    !birthDateSchema.safeParse(birthDate).success ||
    !birthDateSchema.safeParse(referenceDate).success ||
    !Number.isInteger(minimumAge) ||
    minimumAge < 0
  ) {
    return false;
  }

  const years = Number(referenceDate.slice(0, 4)) - Number(birthDate.slice(0, 4));
  const isBirthdayAhead = referenceDate.slice(5) < birthDate.slice(5);
  return (isBirthdayAhead ? years - 1 : years) >= minimumAge;
}

export type ProfileResponse = z.infer<typeof profileResponseSchema>;
export type HeightUpdate = z.infer<typeof heightUpdateSchema>;
export type IdentityUpdate = z.infer<typeof identityUpdateSchema>;
export type InterestedInValue = z.infer<typeof interestedInValueSchema>;
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;
export type PreferencesUpdate = z.infer<typeof preferencesUpdateSchema>;
export type RelationshipIntent = z.infer<typeof relationshipIntentSchema>;
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

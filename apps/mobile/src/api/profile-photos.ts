import {
  completeProfilePhotosRequestSchema,
  profilePhotoListResponseSchema,
  profilePhotoUploadIntentResponseSchema,
  type OnboardingStep,
  type ProfilePhoto,
} from '@pro-date/contracts';
import { File } from 'expo-file-system';
import { z } from 'zod';

import { fetchJson, requestApi, type ApiOptions } from './request';

export interface LocalProfilePhoto {
  height: number;
  mimeType: 'image/jpeg';
  uri: string;
  width: number;
}

interface AddProfilePhotoOptions extends ApiOptions {
  fileFactory?: (uri: string) => Blob;
  formDataFactory?: () => FormData;
  photo: LocalProfilePhoto;
  position: number;
}

export interface CompletedProfilePhotos {
  onboardingStep: OnboardingStep;
  photos: ProfilePhoto[];
}

const cloudinaryUploadResponseSchema = z.object({
  public_id: z.string().trim().min(1).max(255),
  signature: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{40,64}$/),
  version: z.number().int().positive(),
});

const cloudinaryErrorResponseSchema = z.object({
  error: z.object({ message: z.string().trim().min(1).max(500) }),
});

/** API calls are small JSON exchanges; the photo itself gets longer on slow networks. */
const PHOTO_API_TIMEOUT_MS = 20_000;
export const PHOTO_UPLOAD_TIMEOUT_MS = 120_000;

async function requestPhotos(
  options: ApiOptions,
  details: Pick<Parameters<typeof requestApi>[3], 'body' | 'failure' | 'method'>,
  path = '',
): Promise<CompletedProfilePhotos> {
  const reply = await requestApi(
    options,
    `users/me/profile-photos${path}`,
    profilePhotoListResponseSchema,
    {
      ...details,
      timeoutMs: PHOTO_API_TIMEOUT_MS,
      unexpected: 'The server returned an unexpected photo response.',
    },
  );
  return { onboardingStep: reply.onboardingStep, photos: reply.data };
}

export async function listProfilePhotos(options: ApiOptions): Promise<ProfilePhoto[]> {
  return (await requestPhotos(options, { failure: 'Couldn’t load your photos. Try again.' }))
    .photos;
}

export async function addProfilePhoto({
  fileFactory = (uri) => new File(uri),
  formDataFactory = () => new FormData(),
  photo,
  position,
  ...options
}: AddProfilePhotoOptions): Promise<ProfilePhoto[]> {
  const { data: intent } = await requestApi(
    options,
    'users/me/profile-photo-upload-intents',
    profilePhotoUploadIntentResponseSchema,
    {
      method: 'POST',
      failure: 'Couldn’t prepare that photo. Try again.',
      unexpected: 'The server returned an unexpected upload response.',
      timeoutMs: PHOTO_API_TIMEOUT_MS,
    },
  );
  const formData = formDataFactory();
  formData.append('file', fileFactory(photo.uri), 'profile.jpg');
  formData.append('api_key', intent.apiKey);
  formData.append('timestamp', intent.timestamp.toString());
  formData.append('signature', intent.signature);
  formData.append('public_id', intent.publicId);
  formData.append('format', 'jpg');
  formData.append('overwrite', 'false');

  const { body, response } = await fetchJson(
    options.fetchImplementation ?? fetch,
    intent.uploadUrl,
    { body: formData, method: 'POST' },
    PHOTO_UPLOAD_TIMEOUT_MS,
  );

  if (!response.ok) {
    const error = cloudinaryErrorResponseSchema.safeParse(body);
    throw new Error(
      error.success ? error.data.error.message : 'Couldn’t upload that photo. Try again.',
    );
  }
  const uploaded = cloudinaryUploadResponseSchema.safeParse(body);
  if (!uploaded.success || uploaded.data.public_id !== intent.publicId)
    throw new Error('The photo host returned an unexpected response.');

  // Each request asks Clerk for its own token: a slow upload can outlive the short-lived first one.
  const { public_id: publicId, signature, version } = uploaded.data;
  const saved = await requestPhotos(options, {
    method: 'POST',
    body: { position, publicId, signature, version },
    failure: 'Couldn’t save that photo. Try again.',
  });
  return saved.photos;
}

export async function completeProfilePhotos({
  photoIds,
  ...options
}: ApiOptions & { photoIds: string[] }): Promise<CompletedProfilePhotos> {
  const input = completeProfilePhotosRequestSchema.safeParse({ photoIds });
  if (!input.success) throw new Error('Add at least four different photos before continuing.');

  return requestPhotos(options, {
    method: 'PUT',
    body: input.data,
    failure: 'Couldn’t save your photo order. Try again.',
  });
}

export async function deleteProfilePhoto({
  photoId,
  ...options
}: ApiOptions & { photoId: string }): Promise<ProfilePhoto[]> {
  const remaining = await requestPhotos(
    options,
    { method: 'DELETE', failure: 'Couldn’t remove that photo. Try again.' },
    `/${encodeURIComponent(photoId)}`,
  );
  return remaining.photos;
}

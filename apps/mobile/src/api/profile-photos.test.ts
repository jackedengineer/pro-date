import { PROFILE_PHOTO_MAX_BYTES, type ProfilePhoto } from '@pro-date/contracts';

import { reply, requestId, sent, signedIn } from './api-test-support';
import {
  addProfilePhoto,
  completeProfilePhotos,
  deleteProfilePhoto,
  listProfilePhotos,
  PHOTO_UPLOAD_TIMEOUT_MS,
  type LocalProfilePhoto,
} from './profile-photos';

const profilePhoto: ProfilePhoto = {
  deliveryUrl: 'https://res.cloudinary.com/pro-date/image/upload/v1/photo.jpg',
  height: 1200,
  id: '415657ff-2a5d-40bc-89c6-4fd0d85dee1a',
  position: 0,
  width: 960,
};
const photo: LocalProfilePhoto = {
  height: 1200,
  mimeType: 'image/jpeg',
  uri: 'file:///profile.jpg',
  width: 960,
};
const publicId =
  'pro-date/users/729438da-99b3-4d3d-b566-bfe94401829b/profile/31f91663-7e13-4d94-9bfa-683aa92fd09f';
const uploadUrl = 'https://api.cloudinary.com/v1_1/demo/image/upload';
const anySignal = expect.any(AbortSignal) as unknown;

const photoList = (data: ProfilePhoto[], onboardingStep = 'PHOTOS') =>
  reply({ data, onboardingStep, requestId });
const uploadIntent = () =>
  reply(
    {
      data: {
        apiKey: 'public-api-key',
        cloudName: 'demo',
        maxBytes: PROFILE_PHOTO_MAX_BYTES,
        publicId,
        signature: 'a'.repeat(40),
        timestamp: 1_800_000_000,
        uploadUrl,
      },
      requestId,
    },
    201,
  );
const uploadProof = { publicId, signature: 'b'.repeat(40), version: 1_800_000_001 };
const uploaded = () => reply({ ...uploadProof, public_id: publicId });
const addition = {
  fileFactory: () => new Blob(['photo'], { type: 'image/jpeg' }),
  photo,
  position: 0,
};
/** Every photo request also carries the signal its deadline aborts. */
const sentWithDeadline = (...request: Parameters<typeof sent>): [string, object] => {
  const [url, init] = sent(...request);
  return [url, { ...init, signal: anySignal }];
};

describe('profile photo API', () => {
  it('loads the authenticated profile photo draft', async () => {
    const api = signedIn(photoList([profilePhoto]));

    await expect(listProfilePhotos(api)).resolves.toEqual([profilePhoto]);
    expect(api.fetchImplementation).toHaveBeenCalledWith(
      ...sentWithDeadline('GET', '/profile-photos'),
    );
  });

  it('uploads directly with the public intent and confirms the proof with our API', async () => {
    const photoFile = { name: 'profile.jpg', type: 'image/jpeg' };
    const appendedFields: [string, unknown, string | undefined][] = [];
    const formData = {
      append: (key: string, value: unknown, fileName?: string) =>
        appendedFields.push([key, value, fileName]),
    };
    const api = signedIn(uploadIntent(), uploaded(), photoList([profilePhoto]));

    await expect(
      addProfilePhoto({
        ...api,
        ...addition,
        fileFactory: () => photoFile as unknown as Blob,
        formDataFactory: () => formData as unknown as FormData,
      }),
    ).resolves.toEqual([profilePhoto]);

    expect(api.fetchImplementation).toHaveBeenNthCalledWith(
      1,
      ...sentWithDeadline('POST', '/profile-photo-upload-intents'),
    );
    expect(api.fetchImplementation).toHaveBeenNthCalledWith(2, uploadUrl, {
      body: formData,
      method: 'POST',
      signal: anySignal,
    });
    expect(appendedFields).toEqual([
      ['file', photoFile, 'profile.jpg'],
      ['api_key', 'public-api-key', undefined],
      ['timestamp', '1800000000', undefined],
      ['signature', 'a'.repeat(40), undefined],
      ['public_id', publicId, undefined],
      ['format', 'jpg', undefined],
      ['overwrite', 'false', undefined],
    ]);
    expect(JSON.stringify(appendedFields)).not.toContain('api_secret');
    expect(api.fetchImplementation).toHaveBeenNthCalledWith(
      3,
      ...sentWithDeadline('POST', '/profile-photos', { position: 0, ...uploadProof }),
    );
  });

  it('asks for a fresh session token to confirm a slow upload', async () => {
    const api = signedIn(uploadIntent(), uploaded(), photoList([profilePhoto]));
    const getToken = jest
      .fn<Promise<string>, []>()
      .mockResolvedValueOnce('token-before-upload')
      .mockResolvedValueOnce('token-after-upload');

    await addProfilePhoto({ ...api, ...addition, getToken });

    const authorization = (call: number) =>
      (api.fetchImplementation.mock.calls[call] as [string, { headers: Record<string, string> }])[1]
        .headers.Authorization;
    expect(authorization(0)).toBe('Bearer token-before-upload');
    expect(authorization(2)).toBe('Bearer token-after-upload');
  });

  it('gives up on a stalled upload so the photo grid unlocks', async () => {
    jest.useFakeTimers();
    try {
      let uploadSignal: AbortSignal | undefined;
      const api = signedIn(uploadIntent());
      api.fetchImplementation.mockImplementationOnce((_url: string, init: RequestInit) => {
        uploadSignal = init.signal ?? undefined;
        return new Promise<Response>(() => {});
      });

      const outcome = expect(addProfilePhoto({ ...api, ...addition })).rejects.toThrow(
        'That took too long',
      );
      await jest.advanceTimersByTimeAsync(PHOTO_UPLOAD_TIMEOUT_MS);

      await outcome;
      expect(uploadSignal?.aborted).toBe(true);
      expect(api.fetchImplementation).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('surfaces the provider error without sending an invalid confirmation', async () => {
    const api = signedIn(uploadIntent(), reply({ error: { message: 'Upload rejected.' } }, 400));

    await expect(addProfilePhoto({ ...api, ...addition })).rejects.toThrow('Upload rejected.');
    expect(api.fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it('sends the chosen order and returns the next onboarding checkpoint', async () => {
    const photoIds = [
      '415657ff-2a5d-40bc-89c6-4fd0d85dee1a',
      'ae6c047a-ea24-464a-b999-976dc6a771e9',
      '9e303c3d-30d5-4e07-b918-2f3fbf5935db',
      'd55d404d-d27e-431f-b708-b0274ea9b1ed',
    ];
    const api = signedIn(photoList([profilePhoto], 'PROMPTS'));

    await expect(completeProfilePhotos({ ...api, photoIds })).resolves.toEqual({
      onboardingStep: 'PROMPTS',
      photos: [profilePhoto],
    });
    expect(api.fetchImplementation).toHaveBeenCalledWith(
      ...sentWithDeadline('PUT', '/profile-photos', { photoIds }),
    );
  });

  it('deletes an authenticated photo and returns the compacted collection', async () => {
    const api = signedIn(photoList([]));

    await expect(deleteProfilePhoto({ ...api, photoId: profilePhoto.id })).resolves.toEqual([]);
    expect(api.fetchImplementation).toHaveBeenCalledWith(
      ...sentWithDeadline('DELETE', `/profile-photos/${profilePhoto.id}`),
    );
  });

  it('uses the API error message when media is not configured', async () => {
    const error = { code: 'MEDIA_UNAVAILABLE', message: 'Photo uploads are not configured yet.' };

    await expect(listProfilePhotos(signedIn(reply({ error, requestId }, 503)))).rejects.toThrow(
      error.message,
    );
  });
});

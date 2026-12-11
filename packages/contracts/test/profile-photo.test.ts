import { describe, expect, it } from 'vitest';

import {
  completeProfilePhotosRequestSchema,
  createProfilePhotoRequestSchema,
  profilePhotoListResponseSchema,
  profilePhotoUploadIntentResponseSchema,
} from '../src/profile-photo.js';
import { requestId } from './fixtures';

const photoIds = [
  'c0b4c84f-68cb-4ba0-b120-7f5af320be1e',
  'f5b6be07-e137-4652-b072-c58cb3f6c3dd',
  'cff2a792-62bc-48ef-88ec-a9aee6b6797d',
  'd55c9466-4a17-42cd-a37f-4f5ec835579b',
] as const;
const upload = {
  position: 0,
  publicId:
    'pro-date/users/729438da-99b3-4d3d-b566-bfe94401829b/profile/7d256e61-ed8f-41ba-a8bb-7b5dcc279f29',
  signature: 'a'.repeat(40),
  version: 1_790_000_001,
};

describe('profile photo contracts', () => {
  it('accepts a short-lived signed upload intent without exposing a provider secret', () => {
    const response = profilePhotoUploadIntentResponseSchema.parse({
      data: {
        apiKey: '123456789012345',
        cloudName: 'pro-date-dev',
        maxBytes: 10_485_760,
        publicId: upload.publicId,
        signature: upload.signature,
        timestamp: 1_790_000_000,
        uploadUrl: 'https://api.cloudinary.com/v1_1/pro-date-dev/image/upload',
      },
      requestId,
    });

    expect(response.data).not.toHaveProperty('apiSecret');
  });

  it('accepts only the minimum Cloudinary proof needed for server-side confirmation', () => {
    expect(createProfilePhotoRequestSchema.parse(upload)).toEqual(upload);
  });

  it('rejects positions outside the six-slot profile grid', () => {
    expect(createProfilePhotoRequestSchema.safeParse({ ...upload, position: 6 }).success).toBe(
      false,
    );
  });

  it('requires four to six unique photo IDs before advancing to prompts', () => {
    const [first, second, third] = photoIds;

    expect(completeProfilePhotosRequestSchema.parse({ photoIds })).toEqual({ photoIds });
    for (const invalid of [
      [first, second, third],
      [first, second, first, second],
    ])
      expect(completeProfilePhotosRequestSchema.safeParse({ photoIds: invalid }).success).toBe(
        false,
      );
  });

  it('returns ordered delivery metadata without provider credentials', () => {
    const response = profilePhotoListResponseSchema.parse({
      data: [
        {
          deliveryUrl:
            'https://res.cloudinary.com/pro-date-dev/image/upload/c_fill,g_auto,h_1200,w_960/q_auto/f_auto/v1790000001/pro-date/users/user/profile/asset-1',
          height: 1600,
          id: photoIds[0],
          position: 0,
          width: 1200,
        },
      ],
      onboardingStep: 'PHOTOS',
      requestId,
    });

    expect(response.data[0]?.position).toBe(0);
    expect(JSON.stringify(response)).not.toContain('apiKey');
  });
});

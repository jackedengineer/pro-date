import { describe, expect, it, vi } from 'vitest';

import {
  createProfilePhotoProvider,
  ProfilePhotoProviderError,
  type ProfilePhotoCloudinaryClient,
} from '../src/media/profile-photo-provider.js';

const userId = '729438da-99b3-4d3d-b566-bfe94401829b';
const uploadId = '7d256e61-ed8f-41ba-a8bb-7b5dcc279f29';
const publicId = `pro-date/users/${userId}/profile/${uploadId}`;
const foreignPublicId = `pro-date/users/c0b4c84f-68cb-4ba0-b120-7f5af320be1e/profile/${uploadId}`;
const upload = { position: 0, publicId, signature: 'a'.repeat(40), version: 1_790_000_001 };
const resource = {
  asset_id: 'asset-immutable-id',
  bytes: 1_250_000,
  format: 'jpg',
  height: 1600,
  public_id: publicId,
  resource_type: 'image',
  type: 'upload',
  version: 1_790_000_001,
  width: 1200,
};

function setup(overrides: Partial<ProfilePhotoCloudinaryClient> = {}) {
  const client: ProfilePhotoCloudinaryClient = {
    buildDeliveryUrl: vi.fn().mockReturnValue('https://res.cloudinary.com/demo/profile.jpg'),
    deleteResource: vi.fn().mockResolvedValue({ result: 'ok' }),
    deleteResourcesByPrefix: vi.fn().mockResolvedValue({ deleted: {} }),
    getResource: vi.fn().mockResolvedValue(resource),
    listResources: vi.fn().mockResolvedValue({ resources: [] }),
    signUpload: vi.fn().mockReturnValue('a'.repeat(40)),
    verifyResponse: vi.fn().mockReturnValue(true),
    ...overrides,
  };
  const provider = createProfilePhotoProvider({
    apiKey: '123456789012345',
    clock: () => new Date('2026-10-06T12:00:00.000Z'),
    cloudName: 'pro-date-dev',
    client,
    randomId: () => uploadId,
  });
  return { client, provider };
}
const invalidProof: Partial<ProfilePhotoProviderError> = { code: 'INVALID_UPLOAD_PROOF' };

describe('profile photo provider', () => {
  it('creates an authenticated upload intent scoped to the internal user', () => {
    const { client, provider } = setup();

    expect(provider.createUploadIntent(userId)).toEqual({
      apiKey: '123456789012345',
      cloudName: 'pro-date-dev',
      maxBytes: 10_485_760,
      publicId,
      signature: 'a'.repeat(40),
      timestamp: 1_791_288_000,
      uploadUrl: 'https://api.cloudinary.com/v1_1/pro-date-dev/image/upload',
    });
    expect(client.signUpload).toHaveBeenCalledWith({
      format: 'jpg',
      overwrite: false,
      public_id: publicId,
      timestamp: 1_791_288_000,
    });
  });

  it('rejects a forged upload response before reading provider metadata', async () => {
    const { client, provider } = setup({ verifyResponse: vi.fn().mockReturnValue(false) });

    await expect(
      provider.confirmUpload(userId, { ...upload, signature: 'b'.repeat(40) }),
    ).rejects.toMatchObject(invalidProof);
    expect(client.getResource).not.toHaveBeenCalled();
  });

  it('rejects a validly signed asset belonging to another user', async () => {
    const { provider } = setup();

    await expect(
      provider.confirmUpload(userId, { ...upload, publicId: foreignPublicId }),
    ).rejects.toMatchObject(invalidProof);
  });

  it('returns canonical provider metadata for an eligible uploaded photo', async () => {
    const { client, provider } = setup();

    await expect(provider.confirmUpload(userId, { ...upload, position: 2 })).resolves.toEqual({
      bytes: 1_250_000,
      deliveryUrl: 'https://res.cloudinary.com/demo/profile.jpg',
      format: 'jpg',
      height: 1600,
      position: 2,
      providerAssetId: 'asset-immutable-id',
      providerPublicId: publicId,
      providerVersion: 1_790_000_001,
      width: 1200,
    });
    expect(client.buildDeliveryUrl).toHaveBeenCalledWith(publicId, 1_790_000_001);
  });

  it.each([
    { bytes: 10_485_761 },
    { format: 'png' },
    { height: 599 },
    { resource_type: 'video' },
    { type: 'authenticated' },
    { width: 599 },
  ])('rejects ineligible canonical media metadata: %o', async (invalidField) => {
    const { provider } = setup({
      getResource: vi.fn().mockResolvedValue({ ...resource, ...invalidField }),
    });

    await expect(provider.confirmUpload(userId, upload)).rejects.toMatchObject<
      Partial<ProfilePhotoProviderError>
    >({ code: 'INELIGIBLE_MEDIA' });
  });

  it('deletes only an asset scoped to the current internal user', async () => {
    const { client, provider } = setup();

    await expect(provider.deleteUpload(userId, publicId)).resolves.toBeUndefined();
    expect(client.deleteResource).toHaveBeenCalledWith(publicId);
    await expect(provider.deleteUpload(userId, foreignPublicId)).rejects.toMatchObject(
      invalidProof,
    );
  });

  it('lists only uploads that match our own profile asset scheme', async () => {
    const created_at = '2026-10-01T12:00:00Z';
    const { client, provider } = setup({
      listResources: vi.fn().mockResolvedValue({
        next_cursor: 'page-2',
        resources: [
          { created_at, public_id: publicId },
          { created_at, public_id: `pro-date/users/${userId}/profile/../x` },
          { created_at, public_id: 'pro-date/users/brand/banner' },
        ],
      }),
    });

    await expect(provider.listUploads('page-1')).resolves.toEqual({
      assets: [{ createdAt: new Date(created_at), publicId, userId }],
      nextCursor: 'page-2',
    });
    expect(client.listResources).toHaveBeenCalledWith('pro-date/users/', 'page-1');
  });

  it('refuses a listing it cannot read', async () => {
    const { provider } = setup({ listResources: vi.fn().mockResolvedValue({ rows: [] }) });

    await expect(provider.listUploads(undefined)).rejects.toThrow('unexpected listing response');
  });

  it("deletes everything under one member's folder and nothing else", async () => {
    const { client, provider } = setup({
      deleteResourcesByPrefix: vi
        .fn()
        .mockResolvedValueOnce({ deleted: { a: 'deleted' }, partial: true })
        .mockResolvedValueOnce({ deleted: { b: 'deleted' } }),
    });

    await provider.deleteAllUploads(userId);

    expect(client.deleteResourcesByPrefix).toHaveBeenCalledTimes(2);
    expect(client.deleteResourcesByPrefix).toHaveBeenCalledWith(`pro-date/users/${userId}/`);
    await expect(provider.deleteAllUploads('')).rejects.toThrow('A user id is required.');
    await expect(provider.deleteAllUploads('../other')).rejects.toThrow('A user id is required.');
  });
});

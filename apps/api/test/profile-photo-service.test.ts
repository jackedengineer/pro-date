import { describe, expect, it, vi } from 'vitest';

import {
  createProfilePhotoService,
  type ProfilePhotoProvider,
  type ProfilePhotoRepository,
} from '../src/media/profile-photo-service.js';

const userId = '729438da-99b3-4d3d-b566-bfe94401829b';
const photoId = 'c0b4c84f-68cb-4ba0-b120-7f5af320be1e';
const photo = {
  bytes: 1_250_000,
  format: 'jpg',
  height: 1600,
  id: photoId,
  position: 0,
  providerAssetId: 'asset-immutable-id',
  providerPublicId: `pro-date/users/${userId}/profile/provider-id`,
  providerVersion: 1_790_000_001,
  width: 1200,
};
const upload = {
  position: 0,
  publicId: photo.providerPublicId,
  signature: 'a'.repeat(40),
  version: photo.providerVersion,
};

function setup(
  media: Partial<ProfilePhotoProvider>,
  data: Partial<ProfilePhotoRepository>,
  options: Parameters<typeof createProfilePhotoService>[2] = {},
) {
  const provider: ProfilePhotoProvider = {
    confirmUpload: vi.fn().mockResolvedValue(photo),
    createUploadIntent: vi.fn(),
    deleteUpload: vi.fn(),
    getDeliveryUrl: vi.fn().mockReturnValue('https://res.cloudinary.com/demo/photo.jpg'),
    ...media,
  };
  const repository: ProfilePhotoRepository = {
    complete: vi.fn(),
    find: vi.fn(),
    list: vi.fn(),
    remove: vi.fn(),
    save: vi.fn(),
    ...data,
  };
  return {
    provider,
    repository,
    service: createProfilePhotoService(provider, repository, options),
  };
}

describe('profile photo service removal', () => {
  it('removes the database row before deleting an unreferenced provider asset', async () => {
    const deleteUpload = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue({ photo, photos: [], assetReferenced: false });
    const { service } = setup({ deleteUpload }, { remove });

    await expect(service.remove(userId, photoId)).resolves.toEqual([]);
    expect(deleteUpload).toHaveBeenCalledWith(userId, photo.providerPublicId);
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      deleteUpload.mock.invocationCallOrder[0]!,
    );
  });

  it('keeps the image of a photo that a pull request still shows', async () => {
    const remove = vi.fn().mockResolvedValue({ photo, photos: [], assetReferenced: true });
    const { provider, service } = setup({}, { remove });

    await expect(service.remove(userId, photoId)).resolves.toEqual([]);
    expect(provider.deleteUpload).not.toHaveBeenCalled();
  });

  it('reports, but does not fail on, an asset that could not be deleted after removal', async () => {
    const cleanupFailure = new Error('Cloudinary unavailable');
    const deleteUpload = vi.fn().mockRejectedValue(cleanupFailure);
    const remove = vi.fn().mockResolvedValue({ photo, photos: [], assetReferenced: false });
    const onAssetCleanupFailure = vi.fn();
    const { service } = setup({ deleteUpload }, { remove }, { onAssetCleanupFailure });

    await expect(service.remove(userId, photoId)).resolves.toEqual([]);
    expect(onAssetCleanupFailure).toHaveBeenCalledWith(cleanupFailure);
  });

  it('does not call the provider when the owned row does not exist', async () => {
    const { provider, service } = setup({}, { remove: vi.fn().mockResolvedValue(null) });

    await expect(service.remove(userId, photoId)).resolves.toBeNull();
    expect(provider.deleteUpload).not.toHaveBeenCalled();
  });
});

describe('profile photo service upload cleanup', () => {
  it.each([
    ['treats a repeated confirmation as an idempotent read, never deleting the saved photo', 0],
    ['recognizes a replay after the saved photo has been reordered', 2],
  ])('%s', async (_name, position) => {
    const list = vi.fn().mockResolvedValue([{ ...photo, position }]);
    const { provider, repository, service } = setup({}, { list });

    await expect(service.add(userId, upload)).resolves.toMatchObject([{ id: photoId, position }]);
    expect(provider.deleteUpload).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('rejects a different photo in an occupied slot without destructive compensation', async () => {
    const other = { ...photo, providerAssetId: 'other-asset', providerPublicId: 'other-public-id' };
    const { provider, repository, service } = setup(
      {},
      { list: vi.fn().mockResolvedValue([other]) },
    );

    await expect(service.add(userId, upload)).rejects.toMatchObject({
      code: 'PHOTO_SLOT_OCCUPIED',
      name: 'ProfilePhotoSlotConflictError',
    });
    expect(provider.deleteUpload).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('does not delete a photo after an unknown database commit outcome', async () => {
    const databaseError = new Error('Database write failed.');
    const save = vi.fn().mockRejectedValue(databaseError);
    const { provider, service } = setup({}, { list: vi.fn().mockResolvedValue([]), save });

    await expect(service.add(userId, upload)).rejects.toBe(databaseError);
    expect(provider.deleteUpload).not.toHaveBeenCalled();
  });
});

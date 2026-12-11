import { describe, expect, it, vi } from 'vitest';

import { createAccountDeletionService } from '../src/account/account-deletion-service.js';

const subject = 'user_clerk_subject';
const userId = '729438da-99b3-4d3d-b566-bfe94401829b';

function setup() {
  const order: string[] = [];
  const step = <T>(name: string, result: T) =>
    vi.fn(() => {
      order.push(name);
      return Promise.resolve(result);
    });
  const deps = {
    deleteUserData: step<string | null>('data', userId),
    deleteMedia: step('media', undefined),
    deleteIdentity: step('identity', undefined),
    onDeleted: vi.fn(),
    onStepFailure: vi.fn(),
  };
  return { deps, order, service: createAccountDeletionService(deps) };
}

describe('account deletion', () => {
  it('deletes the data first, then media, then the sign-in identity', async () => {
    const { deps, order, service } = setup();

    await expect(service.deleteAccount(subject)).resolves.toEqual({
      deleted: true,
      signInRemoved: true,
    });
    expect(order).toEqual(['data', 'media', 'identity']);
    expect(deps.deleteMedia).toHaveBeenCalledWith(userId);
    expect(deps.onDeleted).toHaveBeenCalledWith(userId);
    expect(deps.onStepFailure).not.toHaveBeenCalled();
  });

  it('changes nothing else when the data cannot be deleted', async () => {
    const { deps, service } = setup();
    deps.deleteUserData.mockRejectedValueOnce(new Error('database down'));

    await expect(service.deleteAccount(subject)).rejects.toThrow('database down');
    expect(deps.deleteMedia).not.toHaveBeenCalled();
    expect(deps.deleteIdentity).not.toHaveBeenCalled();
  });

  it('still removes the sign-in when the member never created a profile', async () => {
    const { deps, service } = setup();
    deps.deleteUserData.mockResolvedValueOnce(null);

    await expect(service.deleteAccount(subject)).resolves.toMatchObject({ signInRemoved: true });
    expect(deps.deleteMedia).not.toHaveBeenCalled();
    expect(deps.onDeleted).not.toHaveBeenCalled();
    expect(deps.deleteIdentity).toHaveBeenCalledWith(subject);
  });

  it('retries a failing step, then reports honestly what is left', async () => {
    const { deps, service } = setup();
    deps.deleteMedia.mockRejectedValueOnce(new Error('timeout'));
    deps.deleteIdentity.mockRejectedValue(new Error('provider unavailable'));

    await expect(service.deleteAccount(subject)).resolves.toEqual({
      deleted: true,
      signInRemoved: false,
    });
    expect(deps.deleteMedia).toHaveBeenCalledTimes(2);
    expect(deps.deleteIdentity).toHaveBeenCalledTimes(3);
    expect(deps.onStepFailure).toHaveBeenCalledTimes(1);
    expect(deps.onStepFailure).toHaveBeenCalledWith('identity', expect.any(Error));
  });

  it('works without media storage configured', async () => {
    const { deps, order } = setup();
    const service = createAccountDeletionService({ ...deps, deleteMedia: null });

    await expect(service.deleteAccount(subject)).resolves.toMatchObject({ deleted: true });
    expect(order).toEqual(['data', 'identity']);
  });
});

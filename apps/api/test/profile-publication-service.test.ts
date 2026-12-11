import { describe, expect, it, vi } from 'vitest';

import { createProfilePublicationService } from '../src/profile/profile-publication-service.js';
import { userId } from './app-support.js';
import { publishedReview, review } from './profile-fixtures.js';

function setup(record: { find?: object; publish?: object }) {
  const repository = {
    find: vi.fn().mockResolvedValue(record.find),
    publish: vi.fn().mockResolvedValue(record.publish),
  };
  const service = createProfilePublicationService(
    repository,
    { list: vi.fn().mockResolvedValue(review.photos) },
    { list: vi.fn().mockResolvedValue(review.prompts) },
  );
  return { repository, service };
}

describe('profile publication service', () => {
  it('assembles a review from canonical profile, photo, and prompt records', async () => {
    const { service } = setup({ find: { profile: review.profile, publishedAt: null } });

    expect(await service.get(userId)).toEqual(review);
  });

  it('returns the canonical completed profile after an idempotent publish', async () => {
    const { profile, publishedAt } = publishedReview;
    const { repository, service } = setup({
      publish: { profile, publishedAt: new Date(publishedAt!) },
    });

    const published = await service.publish(userId);

    expect(published.profile).toEqual(profile);
    expect(published.publishedAt).toBe('2026-10-07T08:45:30.000Z');
    expect(repository.publish).toHaveBeenCalledWith(userId);
  });
});

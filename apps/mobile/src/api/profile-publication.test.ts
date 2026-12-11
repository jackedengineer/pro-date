import type { ProfileReview } from '@pro-date/contracts';

import { publishedReview } from '../features/profile/profile-test-fixtures';
import { reply, requestId, sent, signedIn } from './api-test-support';
import { loadProfileReview, publishProfile } from './profile-publication';

describe('profile publication API', () => {
  it('loads the authenticated profile review', async () => {
    const review: ProfileReview = {
      ...publishedReview,
      profile: {
        ...publishedReview.profile,
        onboardingStatus: 'IN_PROGRESS',
        onboardingStep: 'REVIEW',
      },
      publishedAt: null,
    };
    const api = signedIn(reply({ data: review, requestId }));

    await expect(loadProfileReview(api)).resolves.toEqual(review);
    expect(api.fetchImplementation).toHaveBeenCalledWith(...sent('GET', '/profile-review'));
  });

  it('publishes through an idempotent authenticated request', async () => {
    const api = signedIn(reply({ data: publishedReview, requestId }));

    await expect(publishProfile(api)).resolves.toEqual(publishedReview);
    expect(api.fetchImplementation).toHaveBeenCalledWith(...sent('PUT', '/profile-publication'));
  });

  it('surfaces the safe API error when publication is incomplete', async () => {
    const message = 'Complete the missing profile sections before publishing.';
    const api = signedIn(reply({ error: { code: 'PROFILE_INCOMPLETE', message }, requestId }, 409));

    await expect(publishProfile(api)).rejects.toThrow(message);
  });
});

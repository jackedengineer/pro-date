import type { ProfileReview } from '@pro-date/contracts';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import type { ComponentProps } from 'react';

import { reviewableDraft as review } from '../profile/profile-test-fixtures';
import { ProfileReviewScreen } from './profile-review-screen';

const renderReview = (
  loaded: ProfileReview = review,
  overrides: Partial<ComponentProps<typeof ProfileReviewScreen>> = {},
) =>
  render(
    <ProfileReviewScreen
      loadProfileReview={jest.fn().mockResolvedValue(loaded)}
      onEdit={jest.fn()}
      publishProfile={jest.fn()}
      {...overrides}
    />,
  );

describe('ProfileReviewScreen', () => {
  it('can review an already-published profile and return to the published actions after saving', async () => {
    const published: ProfileReview = { ...review, publishedAt: '2026-10-08T00:00:00.000Z' };
    const onDiscover = jest.fn();
    const view = await renderReview(published, {
      onDiscover,
      publishProfile: jest.fn().mockResolvedValue(published),
    });
    await fireEvent.press(await view.findByRole('button', { name: 'Review my profile' }));
    await fireEvent.press(await view.findByRole('button', { name: 'Publish profile' }));
    await fireEvent.press(await view.findByRole('button', { name: 'Explore profiles' }));
    expect(onDiscover).toHaveBeenCalledTimes(1);
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the real discovery preview from server-owned profile data', async () => {
    const view = await renderReview();

    expect(await view.findByText('Looking like you?')).toBeTruthy();
    expect(view.getByTestId('review-lead-photo')).toHaveProp('contentFit', 'cover');
    expect(view.getByText(/Avery,/)).toBeTruthy();
    expect(view.getByText('Bengaluru, Karnataka')).toBeTruthy();
    expect(view.getByText('Non-binary')).toBeTruthy();
    expect(view.getByText('they/them')).toBeTruthy();
    expect(view.getByText('The thing I would happily spend a weekend building is…')).toBeTruthy();
    expect(view.getByText('I build tiny tools that make creative work feel lighter.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Publish profile' })).toBeEnabled();
  });

  it('honors profile visibility controls in the preview', async () => {
    const hiddenReview: ProfileReview = {
      ...review,
      profile: {
        ...review.profile,
        arePronounsVisible: false,
        isGenderVisible: false,
        isHeightVisible: false,
      },
    };
    const view = await renderReview(hiddenReview);

    await view.findByText(/Avery,/);
    // What other people see carries none of the hidden details…
    const visible = within(view.getByTestId('review-visible-details'));
    expect(visible.queryByText('Non-binary')).toBeNull();
    expect(visible.queryByText('they/them')).toBeNull();
    expect(visible.queryByText('173 cm')).toBeNull();
    // …while the member can still see and change them, labelled as hidden.
    expect(view.getByText('Your gender and pronouns are hidden on your profile.')).toBeTruthy();
    expect(view.getByText('Hidden on your profile.')).toBeTruthy();
  });

  it.each([4, 6])(
    'shows all %i uploaded photos in stable, explicitly sized frames',
    async (count) => {
      const photos = Array.from({ length: count }, (_, position) => ({
        ...review.photos[0]!,
        id: `00000000-0000-4000-8000-${(position + 1).toString().padStart(12, '0')}`,
        position,
        deliveryUrl: `https://images.example/photo-${position}.jpg`,
      }));
      const view = await renderReview({ ...review, photos });

      await view.findByText(/Avery,/);
      expect(view.getByTestId('review-lead-photo')).toHaveProp('source', [
        { uri: photos[0]!.deliveryUrl },
      ]);
      await fireEvent(view.getByTestId('review-photo-gallery'), 'layout', {
        nativeEvent: { layout: { width: 288, height: 0, x: 0, y: 0 } },
      });
      for (const [index, photo] of photos.slice(1).entries()) {
        expect(view.getByTestId(`review-photo-frame-${index + 1}`)).toHaveStyle({
          width: 140,
          height: 175,
        });
        expect(view.getByLabelText(`Profile photo ${index + 2} preview`)).toHaveProp('source', [
          {
            uri: photo.deliveryUrl,
          },
        ]);
        expect(view.getByLabelText(`Profile photo ${index + 2} preview`)).toHaveProp(
          'contentFit',
          'cover',
        );
      }
      expect(view.getAllByLabelText(/Profile photo \d+ preview/)).toHaveLength(count - 1);

      await fireEvent(view.getByTestId('review-photo-gallery'), 'layout', {
        nativeEvent: { layout: { width: 248, height: 0, x: 0, y: 0 } },
      });
      expect(view.getByTestId('review-photo-frame-1')).toHaveStyle({ width: 120, height: 150 });
    },
  );

  it('includes the rest of the photos when reviewing a published profile', async () => {
    const view = await renderReview({
      ...review,
      publishedAt: '2026-10-21T00:00:00.000Z',
    });
    await fireEvent.press(await view.findByRole('button', { name: 'Review my profile' }));
    expect(view.getByTestId('review-photo-frame-3')).toBeTruthy();
    expect(view.getByText(review.prompts[2]!.answer)).toBeTruthy();
  });

  it('offers direct edits without losing the review checkpoint', async () => {
    const onEdit = jest.fn();
    const view = await renderReview(review, { onEdit });

    await view.findByText(/Avery,/);
    await fireEvent.press(view.getByRole('button', { name: 'Edit photos' }));

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith('photos', review.profile);
  });

  it('publishes once and shows an honest completion state', async () => {
    const published: ProfileReview = {
      ...review,
      profile: {
        ...review.profile,
        onboardingStatus: 'COMPLETE',
        onboardingStep: 'COMPLETE',
      },
      publishedAt: '2026-10-07T08:45:30.000Z',
    };
    const publishProfile = jest.fn().mockResolvedValue(published);
    const view = await renderReview(review, { publishProfile });

    await fireEvent.press(await view.findByRole('button', { name: 'Publish profile' }));

    expect(publishProfile).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.getByText('Your profile is live.')).toBeTruthy());
    expect(view.getByRole('button', { name: 'Review my profile' })).toBeTruthy();
  });

  it('keeps load failures recoverable', async () => {
    const loadProfileReview = jest
      .fn()
      .mockRejectedValueOnce(new Error('The API is unavailable.'))
      .mockResolvedValueOnce(review);
    const view = await renderReview(undefined, { loadProfileReview });

    expect(await view.findByText('The API is unavailable.')).toBeTruthy();
    expect(view.getByRole('alert')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Retry profile review' }));
    await waitFor(() => expect(view.getByText(/Avery,/)).toBeTruthy());
    expect(loadProfileReview).toHaveBeenCalledTimes(2);
  });
});

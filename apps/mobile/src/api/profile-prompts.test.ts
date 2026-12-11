import { publishedReview } from '../features/profile/profile-test-fixtures';
import { reply, requestId, sent, signedIn } from './api-test-support';
import { completeProfilePrompts, listProfilePrompts } from './profile-prompts';

const saved = publishedReview.prompts;
const prompts = saved.map(({ answer, position, promptId }) => ({ answer, position, promptId }));

describe('profile prompt API', () => {
  it('loads the authenticated prompt draft', async () => {
    const api = signedIn(reply({ data: saved, onboardingStep: 'PROMPTS', requestId }));

    await expect(listProfilePrompts(api)).resolves.toEqual(saved);
    expect(api.fetchImplementation).toHaveBeenCalledWith(...sent('GET', '/profile-prompts'));
  });

  it('validates and commits three answers in presentation order', async () => {
    const api = signedIn(reply({ data: saved, onboardingStep: 'REVIEW', requestId }));

    await expect(completeProfilePrompts({ ...api, prompts })).resolves.toEqual({
      answers: saved,
      onboardingStep: 'REVIEW',
    });
    expect(api.fetchImplementation).toHaveBeenCalledWith(
      ...sent('PUT', '/profile-prompts', { prompts }),
    );
  });

  it('rejects a weak answer before making a network request', async () => {
    const api = signedIn();
    const weak = [{ ...prompts[0]!, answer: 'Coffee.' }, ...prompts.slice(1)];

    await expect(completeProfilePrompts({ ...api, prompts: weak })).rejects.toThrow(
      'Write three distinct answers with at least five words or 30 characters each.',
    );
    expect(api.fetchImplementation).not.toHaveBeenCalled();
  });
});

import { reply, requestId, sent, signedIn } from './api-test-support';
import { bootstrapCurrentUser } from './current-user';

const user = {
  id: '729438da-99b3-4d3d-b566-bfe94401829b',
  onboardingStep: 'NAME',
  onboardingStatus: 'NOT_STARTED',
};

describe('bootstrapCurrentUser', () => {
  it('sends the Clerk session as a bearer token and parses the contract', async () => {
    const api = signedIn(reply({ data: user, requestId }));

    await expect(bootstrapCurrentUser(api)).resolves.toEqual(user);
    expect(api.fetchImplementation).toHaveBeenCalledWith(...sent('PUT', ''));
  });

  it('fails before making a request when no active session token exists', async () => {
    const api = { ...signedIn(), getToken: () => Promise.resolve(null) };

    await expect(bootstrapCurrentUser(api)).rejects.toThrow('Your session expired. Sign in again.');
    expect(api.fetchImplementation).not.toHaveBeenCalled();
  });

  it('returns a safe message for an API failure', async () => {
    const error = { code: 'INTERNAL_ERROR', message: 'Something went wrong.' };

    await expect(bootstrapCurrentUser(signedIn(reply({ error, requestId }, 500)))).rejects.toThrow(
      'Something went wrong.',
    );
  });

  it('rejects a successful response that violates the shared contract', async () => {
    await expect(bootstrapCurrentUser(signedIn(reply({ data: {} })))).rejects.toThrow(
      'The server returned an unexpected response.',
    );
  });
});

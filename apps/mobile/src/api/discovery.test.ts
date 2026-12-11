import { reply, requestId, signedIn } from './api-test-support';
import { createDiscoveryApi } from './discovery';

describe('discovery API client', () => {
  it('authenticates and validates paginated responses', async () => {
    const page = { data: [], nextCursor: null, requestId };
    const server = signedIn(reply(page));
    await expect(
      createDiscoveryApi(server).browse({ radiusKm: 25, minAge: 18, maxAge: 99 }),
    ).resolves.toEqual(page);
    expect(server.fetchImplementation).toHaveBeenCalledWith(
      expect.stringContaining('/v1/discovery?'),
      expect.objectContaining({}),
    );
  });
  it('does not fetch with an expired session or accept malformed server data', async () => {
    const server = signedIn(reply({ data: [{ latitude: 12 }], nextCursor: null, requestId }));
    const expired = createDiscoveryApi({ ...server, getToken: () => Promise.resolve(null) });
    await expect(expired.inbox()).rejects.toThrow('session expired');
    expect(server.fetchImplementation).not.toHaveBeenCalled();
    await expect(createDiscoveryApi(server).inbox()).rejects.toThrow('unexpected response');
  });
});

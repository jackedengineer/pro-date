import { apiBaseUrl, reply, signedIn } from './api-test-support';
import { createMessagingApi } from './messaging';
const id = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
function setup(data: unknown) {
  const server = signedIn(reply({ data, requestId: id }));
  return { fetchImplementation: server.fetchImplementation, api: createMessagingApi(server) };
}
describe('message interaction client boundaries', () => {
  it('uses desired-state PUT without supplying actor identity', async () => {
    const context = { messageId: id, revision: 1, replyTo: null, reactions: [] };
    const { api, fetchImplementation } = setup(context);
    await api.setReaction(other, id, { reaction: 'HEART', expectedRevision: 0 });
    expect(fetchImplementation).toHaveBeenCalledWith(
      `${apiBaseUrl}/v1/conversations/${other}/messages/${id}/reaction`,
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ reaction: 'HEART', expectedRevision: 0 }),
      }),
    );
  });
  it('rejects a context ACK for a different message', async () => {
    const { api } = setup({ messageId: other, revision: 1, replyTo: null, reactions: [] });
    await expect(
      api.setReaction(other, id, { reaction: null, expectedRevision: 1 }),
    ).rejects.toThrow('unexpected response');
  });
  it('bounds context batches before issuing a request', async () => {
    const { api, fetchImplementation } = setup([]);
    await expect(api.contexts(id, Array<string>(51).fill(id))).rejects.toThrow();
    expect(fetchImplementation).not.toHaveBeenCalled();
  });
});

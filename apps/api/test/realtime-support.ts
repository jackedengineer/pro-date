import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { MessagingRepository } from '@pro-date/database';
import pino from 'pino';
import { io, type Socket } from 'socket.io-client';
import { onTestFinished, vi } from 'vitest';

import { createMessagingRealtime } from '../src/messaging/messaging-realtime.js';

type RealtimeOptions = Parameters<typeof createMessagingRealtime>[1];

/** Realtime messaging on a free local port. It and its clients close when the test finishes. */
export async function startRealtime({
  repository,
  ...options
}: Pick<RealtimeOptions, 'authenticate'> &
  Partial<Omit<RealtimeOptions, 'repository'>> & { repository?: Partial<MessagingRepository> }) {
  const http = createServer();
  const realtime = createMessagingRealtime(http, {
    repository: {
      claimEvents: vi.fn().mockResolvedValue([]),
      ...repository,
    } as unknown as MessagingRepository,
    logger: pino({ level: 'silent' }),
    ...options,
  });
  const clients: Socket[] = [];
  const close = async () => {
    for (const client of clients) client.disconnect();
    await realtime.close();
  };
  onTestFinished(close);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const { port } = http.address() as AddressInfo;
  return {
    realtime,
    close,
    connect: (token: string) => {
      const client = io(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        auth: { token },
        reconnection: false,
      });
      clients.push(client);
      return client;
    },
  };
}

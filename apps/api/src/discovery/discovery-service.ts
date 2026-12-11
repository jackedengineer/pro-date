import {
  discoveryProfileSchema,
  incomingPullRequestSchema,
  type DiscoveryProfile,
  type DiscoveryQuery,
  type InboxQuery,
  type IncomingPullRequest,
  type Match,
} from '@pro-date/contracts';
import type { DiscoveryRepository, PublicProfileRecord, PagePosition } from '@pro-date/database';

import { decodeDiscoveryCursor, encodeDiscoveryCursor } from './cursor.js';

export function createDiscoveryService(
  repository: DiscoveryRepository,
  getDeliveryUrl: (publicId: string, version: number) => string,
  clock: () => Date = () => new Date(),
) {
  /** Public profiles by user id, without any that is no longer complete enough to show. */
  async function assemble(records: PublicProfileRecord[]): Promise<Map<string, DiscoveryProfile>> {
    const media = await repository.media(records.map((record) => record.userId));
    const profiles = new Map<string, DiscoveryProfile>();
    for (const record of records) {
      const photos = media.photos.filter((photo) => photo.userId === record.userId);
      const prompts = media.prompts.filter((prompt) => prompt.userId === record.userId);
      if (photos.length < 4 || prompts.length !== 3) continue;
      // The response schema is the allowlist: it strips every column that is not public.
      const profile = discoveryProfileSchema.parse({
        ...record,
        photos: photos.map((photo) => ({
          ...photo,
          deliveryUrl: getDeliveryUrl(photo.providerPublicId, photo.providerVersion),
        })),
        prompts,
      });
      profiles.set(record.userId, profile);
    }
    return profiles;
  }
  /** One page of rows whose member can still be shown, and the cursor for the page after it. */
  async function page<Row extends PublicProfileRecord, Item>(
    scope: string,
    query: InboxQuery,
    load: (start: PagePosition) => Promise<Row[]>,
    key: (row: Row) => { id: string; at: string },
    present: (row: Row, profile: DiscoveryProfile) => Item,
  ) {
    const start: PagePosition =
      query.cursor === undefined
        ? { ceiling: clock().toISOString() }
        : decodeDiscoveryCursor(query.cursor, scope);
    const records = await load(start);
    const selected = records.slice(0, query.limit);
    const profiles = await assemble(selected);
    const last = selected.at(-1);
    return {
      data: selected.flatMap((row) => {
        const profile = profiles.get(row.userId);
        return profile === undefined ? [] : [present(row, profile)];
      }),
      nextCursor:
        records.length > query.limit && last !== undefined
          ? encodeDiscoveryCursor(scope, { ...key(last), ceiling: start.ceiling })
          : null,
    };
  }
  const { send, respond, pass, block, report } = repository;
  return {
    browse: (viewerId: string, query: DiscoveryQuery) =>
      page(
        `discovery:${viewerId}:${query.radiusKm}:${query.minAge}:${query.maxAge}`,
        query,
        (start) => repository.browse(viewerId, query, start),
        (row) => ({ id: row.userId, at: row.cursorAt }),
        (_row, profile) => profile,
      ),
    inbox: (viewerId: string, query: InboxQuery) =>
      page(
        `inbox:${viewerId}`,
        query,
        (start) => repository.inbox(viewerId, query, start),
        (row) => ({ id: row.requestId, at: row.requestAt }),
        (row, sender): IncomingPullRequest =>
          incomingPullRequestSchema.parse({
            id: row.requestId,
            sender,
            comment: row.comment,
            createdAt: row.requestAt,
            target:
              row.targetType === 'PHOTO'
                ? {
                    type: 'PHOTO',
                    id: row.targetId,
                    deliveryUrl: getDeliveryUrl(row.photoPublicId!, row.photoVersion!),
                  }
                : {
                    type: 'PROMPT',
                    id: row.targetId,
                    promptId: row.promptId,
                    answer: row.promptAnswer,
                  },
          }),
      ),
    listMatches: (viewerId: string, query: InboxQuery) =>
      page(
        `matches:${viewerId}`,
        query,
        (start) => repository.listMatches(viewerId, query, start),
        (row) => ({ id: row.matchId, at: row.matchAt }),
        (row, profile): Match => ({ id: row.matchId, profile, createdAt: row.matchAt }),
      ),
    send,
    respond,
    pass,
    block,
    report,
  };
}

export type DiscoveryService = ReturnType<typeof createDiscoveryService>;
